import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {readFileSync} from "node:fs";
import {readVerifiedShard,createShardSession} from "./regional-io.mjs";
import {compileTopology} from "./road-topology.mjs";
let assertions=0;
const check=(value,message)=>{assert.ok(value,message);assertions++};
const equal=(a,b)=>{assert.deepEqual(a,b);assertions++};
async function rejects(fn,pattern){await assert.rejects(fn,pattern);assertions++}
const bytes=new Uint8Array([1,2,3,4]);
const hash=createHash("sha256").update(bytes).digest("hex");
const e=key=>({key,url:"https://example.invalid/"+key,bytes:4,sha256:hash});
const good=async()=>new Response(new ReadableStream({start(c){c.enqueue(bytes.slice(0,2));c.enqueue(bytes.slice(2));c.close()}}));
equal(await readVerifiedShard(e("A"),{fetcher:good,subtle:webcrypto.subtle}),bytes);
await rejects(()=>readVerifiedShard({...e("A"),sha256:"0".repeat(64)},{fetcher:good,subtle:webcrypto.subtle}),/digest/);
await rejects(()=>readVerifiedShard(e("A"),{fetcher:async()=>new Response(new Uint8Array(5)),subtle:webcrypto.subtle}),/byte limit/);
await rejects(()=>readVerifiedShard(e("A"),{fetcher:async()=>new Response(new Uint8Array(3)),subtle:webcrypto.subtle}),/truncated/);
let cancel=0,completeOld,started=[];
const fetcher=async(url,{signal})=>{
  const key=url.split("/").pop();started.push(key);
  if(key==="slow"){
    signal.addEventListener("abort",()=>cancel++,{once:true});
    return await new Promise(resolve=>{completeOld=()=>resolve(new Response(bytes))});
  }
  return good();
};
const session=createShardSession({maxBytes:65548,maxConcurrent:1,maxEntries:2,fetcher,subtle:webcrypto.subtle});
session.setDesired([e("slow")]);await Promise.resolve();
session.setDesired([e("new")]);
equal(cancel,1);equal(started,["slow"]);equal(session.snapshot().reservedBytes,65548);
completeOld();await session.idle();equal(started,["slow","new"]);
check(!session.borrow("slow",()=>{}));check(session.borrow("new",b=>equal([...b],[1,2,3,4])));
for(let i=0;i<1000;i++){
  session.setDesired([e("window"+i)]);
  const s=await session.idle();check(s.residentBytes+s.reservedBytes<=65548);check(s.rawOwnedBytes<=8);
  check(session.borrow("window"+i,()=>{}));
}
await session.close();equal(session.snapshot().rawOwnedBytes,0);equal(session.snapshot().inflight,0);
const failed=createShardSession({maxBytes:70000,maxEntries:2,maxConcurrent:1,fetcher:async()=>new Response(null,{status:503}),subtle:webcrypto.subtle});
failed.setDesired([e("bad")]);await failed.idle();equal(failed.snapshot().failed.length,1);equal(failed.snapshot().inflight,0);await failed.close();
const n=(id,lat,lon)=>({id:String(id),lat,lon});
const w=(id,nodes,tags={})=>({id:String(id),nodes:nodes.map(String),tags:{highway:"residential",...tags}});
const rel=(id,from,via,to,rule)=>({id:String(id),tags:{type:"restriction",restriction:rule},members:[{role:"from",type:"way",ref:String(from)},{role:"via",type:"node",ref:String(via)},{role:"to",type:"way",ref:String(to)}]});
const source={nodes:[n(1,0,0),n(2,1,1),n(3,2,2),n(4,1,1),n(5,1,2),n(6,1,0),n(7,0,2)],ways:[w(10,[1,2,3]),w(11,[4,5],{bridge:"yes",layer:"1"}),w(12,[2,6],{oneway:"-1"}),w(13,[2,7],{access:"private"}),w(14,[2,5],{motor_vehicle:"no"}),w(15,[2,7],{highway:"footway"})],relations:[rel(100,10,2,12,"no_left_turn")]};
const d=compileTopology(source,"driving");
check(!d.edges.some(x=>["13","14","15"].includes(x.way)));
check(d.edges.some(x=>x.way==="12"&&x.from==="6"&&x.to==="2"));
check(!d.edges.some(x=>x.way==="12"&&x.from==="2"&&x.to==="6"));
check(!d.turnAllowed("10:1:1","11:1:1")); // crossing coordinate, no shared node
check(!d.completeForPilot); // restriction targets missing direction; conservative block
const walking=compileTopology(source,"walking");check(walking.completeForPilot);check(walking.edges.some(x=>x.way==="14"));check(walking.edges.some(x=>x.way==="15"));
check(walking.turnAllowed("10:1:1","12:1:1"));
const s2={...source,ways:source.ways.map(x=>x.id==="12"?w(12,[2,6]):x)};
const restricted=compileTopology(s2,"driving");check(restricted.completeForPilot);check(!restricted.turnAllowed("10:1:1","12:1:1"));check(restricted.turnAllowed("10:1:1","10:2:1"));
const only=compileTopology({...s2,relations:[rel(101,10,2,12,"only_right_turn")]},"driving");check(only.turnAllowed("10:1:1","12:1:1"));check(!only.turnAllowed("10:1:1","10:2:1"));
const malformed=compileTopology({...s2,ways:[...s2.ways,w(99,[1,999])]},"driving");check(!malformed.completeForPilot);check(!malformed.turnAllowed("10:1:1","10:2:1"));
const viaWay={...rel(102,10,2,12,"no_right_turn"),members:[{role:"from",type:"way",ref:"10"},{role:"via",type:"way",ref:"11"},{role:"to",type:"way",ref:"12"}]};
check(!compileTopology({...s2,relations:[viaWay]},"driving").completeForPilot);
for(let i=0;i<500;i++){
 const shifted={...s2,nodes:s2.nodes.map(n=>({...n,lon:n.lon+0.00001*i}))};
 const graph=compileTopology(shifted,"driving");check(graph.completeForPilot);equal(graph.edges,restricted.edges);check(!graph.turnAllowed("10:1:1","11:1:1"));
}
console.log(JSON.stringify({syntheticAssertions:assertions,windowCycles:1000,coordinatePerturbations:500}));
if(process.argv[2]){
 const source=JSON.parse(readFileSync(process.argv[2],"utf8"));
 for(const mode of ["walking","driving"]){
  const g=compileTopology(source,mode);
  console.log(JSON.stringify({source:"bounded OSM pilot",mode,nodes:g.vertices.size,edges:g.edges.length,issues:g.issues.slice(0,30),issueCount:g.issues.length,completeForPilot:g.completeForPilot}));
 }
}
