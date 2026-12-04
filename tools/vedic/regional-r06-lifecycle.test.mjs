import {createRegionalPool} from "./regional-core-r06.mjs";
import {createShardSession} from "./regional-io-r06.mjs";
// Synthetic transport and digest adapter: tests ownership, not cryptography.
export async function run(){
 let checks=0;
 const check=(v,m)=>{if(!v)throw Error(m);checks++};
 const eq=(a,b,m)=>check(JSON.stringify(a)===JSON.stringify(b),m+": "+JSON.stringify(a));
 const entry=key=>({key,url:"https://example.invalid/"+key,bytes:4,sha256:"0".repeat(64)});
 const data=new Uint8Array([1,2,3,4]);
 const subtle={digest:async(_,bytes)=>{if(bytes.length!==4)throw Error("fixture bytes");return new Uint8Array(32)}};
 const response=()=>{let sent=false;return {ok:true,body:{getReader:()=>({read:async()=>sent?{done:true}:(sent=true,{done:false,value:data.slice()}),cancel:async()=>{},releaseLock(){}})}}};
 const p=createRegionalPool({maxBytes:20,maxEntries:3,maxConcurrent:2});
 p.setDesired([{key:"A",peakBytes:8},{key:"B",peakBytes:8}]);
 const [a,b]=p.admit().started;
 check(p.settle(a.token,{bytes:4,ok:true}).accepted,"resident accepted");
 eq(p.dispose(),{cancel:[b.token],evicted:["A"]},"dispose reports all ownership");
 eq(p.snapshot(),{residentBytes:0,reservedBytes:8,resident:0,inflight:1},"retain outstanding reservation");
 eq(p.admit(),{started:[],evicted:[]},"cannot restart disposed pool");
 check(!p.settle(b.token,{bytes:4,ok:true}).accepted,"late result rejected");
 eq(p.snapshot(),{residentBytes:0,reservedBytes:0,resident:0,inflight:0},"all ownership released");
 eq(p.dispose(),{cancel:[],evicted:[]},"idempotent dispose");
 let rejected=false;try{p.setDesired([{key:"C",peakBytes:1}])}catch{rejected=true}check(rejected,"closed pool rejects new desired");
 const s=createShardSession({maxBytes:65548,maxEntries:2,maxConcurrent:1,fetcher:async()=>response(),subtle});
 for(let i=0;i<100;i++){
  s.setDesired([entry("window"+i)]);const q=await s.idle();
  check(q.rawOwnedBytes===q.residentBytes,"raw and ledger agree");
  check(q.residentBytes+q.reservedBytes<=65548,"bounded budget");
  check(s.borrow("window"+i,bytes=>eq([...bytes],[1,2,3,4],"current shard")),"borrow current");
 }
 const end=await s.close();
 for(const k of ["residentBytes","reservedBytes","resident","inflight","rawOwnedBytes","desired"])eq(end[k],0,"terminal "+k);
 eq(await s.close(),end,"session close idempotent");
 let complete,observedSignal;
 const slow=createShardSession({maxBytes:65548,maxEntries:2,maxConcurrent:1,subtle,fetcher:async(_,opts)=>{observedSignal=opts.signal;return new Promise(resolve=>{complete=()=>resolve(response())})}});
 slow.setDesired([entry("slow")]);
 const closing=slow.close();
 check(observedSignal.aborted,"active transport cancelled");
 eq(slow.snapshot().reservedBytes,65548,"reservation remains while transport pending");
 complete();const done=await closing;
 for(const k of ["residentBytes","reservedBytes","resident","inflight","rawOwnedBytes","desired"])eq(done[k],0,"late completion "+k);
 return checks;
}
console.log("KUIPER-R06 lifecycle checks:",await run());
