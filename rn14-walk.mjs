// SPDX-License-Identifier: Apache-2.0
// RN14 offline acceptance fixture. Never mutates application files.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import proj4 from 'proj4';
import {buildRoutingGraph,routeCandidate} from './tools/vedic/snapshot-routing.mjs';
import {compileTopology} from './tools/vedic/road-topology.mjs';
import {createCc001Projector} from './tools/satnav/regional/cc001-projector.mjs';
const data=process.argv[2]??'./rn14-data';
const read=async name=>readFile(data+'/'+name,'utf8');
const ranges=([a,b],[c,d],r)=>[Math.min(a,c)-r,Math.min(b,d)-r,Math.max(a,c)+r,Math.max(b,d)+r];
const tiles=(bb,p)=>{const keys=[];for(let i=Math.floor(bb[0]/p);i<=Math.floor(bb[2]/p);i++)for(let j=Math.floor(bb[1]/p);j<=Math.floor(bb[3]/p);j++)keys.push(i+'/'+j);return keys};
const sorted=(xs)=>[...xs].sort();
const gap=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const raw=new Map(),full={nodes:new Map(),ways:new Map(),relations:new Map()};
for(const i of [258,259])for(const j of [87,88]){
 const name=i+'-'+j,txt=await read(name+'.json'),m=JSON.parse(await read(name+'.meta.json'));
 assert.equal(createHash('sha256').update(txt).digest('hex'),m.sha256);
 const rows=JSON.parse(txt);
 assert.equal(rows.length,m.rows);
 raw.set(i+'/'+j,m);
 for(const {record_type,osm_id,record_json} of rows){
  const k=full[record_type];assert.ok(k);
  if(k.has(osm_id))assert.equal(k.get(osm_id),record_json);else k.set(osm_id,record_json);
 }
}
const source=Object.fromEntries(Object.entries(full).map(([k,m])=>[k,[...m.values()].map(JSON.parse)]));
const graph=buildRoutingGraph(source,'walking',(s,m)=>compileTopology(s,m,{maxNodes:400000,maxWays:100000,maxEdges:350000,maxWayRefs:700000}));
assert.deepEqual(graph.issues,[]);
const project=createCc001Projector(proj4);
const xy=new Map([...graph.active].map(k=>{const n=graph.sourceVertices.get(k);return [k,project('EPSG:27700',[n.lon,n.lat])]}));
const edges=new Map(graph.edges.map(e=>[e.id,e]));
const near=(p,limit=1)=>[...xy].map(([id,q])=>[id,gap(p,q)]).sort((a,b)=>a[1]-b[1]||a[0].localeCompare(b[0])).slice(0,limit).map(e=>e[0]);
const cells=(point)=>point.map(v=>Math.floor(v/2048)).join('/');
const cross=(a,b)=>cells(xy.get(a))!==cells(xy.get(b));
const checkPath=(start,r,end)=>{assert.equal(r.status,'candidate');let at=start;for(const id of r.edges){const e=edges.get(id);assert.equal(e.from,at);at=e.to;}assert.equal(at,end);};
let scenario;
let start;
search: for(const st of near([530360,180290],26)){
 start=st;
for(const end of near([530980,180525],10)){
 const r=routeCandidate(graph,start,end);
 if(r.status!=='candidate'||r.distanceMm>1000000)continue;
 for(let i=1;i<r.edges.length-1;i++){
  const incoming=edges.get(r.edges[i-1]),next=edges.get(r.edges[i]);
  for(const turn of graph.adj.get(next.from)??[]){
   if(turn.to===next.to||turn.to===incoming.from||!graph.turnAllowed(incoming.id,turn.id))continue;
   if(gap(xy.get(turn.to),xy.get(start))>350||!r.edges.slice(i).some(id=>{const e=edges.get(id);return cross(e.from,e.to)}))continue;
   const reroute=routeCandidate(graph,turn.to,end);
   if(reroute.status!=='candidate'||!reroute.edges.some(id=>{const e=edges.get(id);return cross(e.from,e.to)}))continue;
   scenario={start,end,planned:r,wrong:turn,reroute};break;
  }
  if(scenario)break;
 }
 if(scenario)break search;
}
}
assert.ok(scenario,'no real wrong-turn scenario found');
const {end,planned,wrong,reroute}=scenario;
checkPath(start,planned,end);checkPath(wrong.to,reroute,end);
// Precompile eligible directed edges offline. Preserve source topology and forbidden predecessor IDs.
const incoming=new Map();
for(const e of graph.edges){if(!incoming.has(e.to))incoming.set(e.to,[]);incoming.get(e.to).push(e.id);}
const shards=new Map(), coarsened=new Map();
for(const e of graph.edges){
 const blocked=(incoming.get(e.from)??[]).filter(id=>!graph.turnAllowed(id,e.id));
 const rec=[e.id,e.way,e.from,e.to,e.mm,...[xy.get(e.from),xy.get(e.to)].map(p=>p.map(v=>Math.round(v*1000))),blocked];
 for(const [pitch,index] of [[128,shards],[2048,coarsened]])for(const k of tiles(ranges(xy.get(e.from),xy.get(e.to),0),pitch)){if(!index.has(k))index.set(k,[]);index.get(k).push(rec);}
}
const encoded=new Map([...shards].map(([k,records])=>[k,gzipSync(JSON.stringify(records))]));
const segments=planned.edges.map(id=>{const e=edges.get(id);return [xy.get(e.from),xy.get(e.to)];});
const summarize=items=>({shards:items.length,bytes:items.reduce((n,x)=>n+x.bytes,0),rows:items.reduce((n,x)=>n+x.rows,0)});
const demand=(p,r,pitch)=>new Set([ranges(p,p,r),...segments.map(([a,b])=>ranges(a,b,100))].flatMap(b=>tiles(b,pitch)));
const baseline=(sets)=>summarize(sorted(new Set(sets.flatMap(d=>[...d]))).map(k=>{assert.ok(raw.has(k),'baseline needs '+k);return raw.get(k);}));
const results=[];
for(const radius of [50,100,200,300]){
 const pre=demand(xy.get(start),radius,128),post=demand(xy.get(wrong.to),radius,128);
 const receipts=new Map();
 function loaded(keys){return sorted(keys).flatMap(k=>{
  if(!encoded.has(k))return [];
  if(!receipts.has(k)){const bytes=encoded.get(k);const records=JSON.parse(gunzipSync(bytes));receipts.set(k,{bytes:bytes.length,rows:records.length,records});}
  return receipts.get(k).records;
 });}
 function candidate(from,to,records,prior){
  const by=new Map(),active=new Set(),adj=new Map(),positions=new Map();
  for(const [id,way,a,b,mm,p,q,blocked] of records){
   if(by.has(id))continue;
   const e={id,way,from:a,to:b,mm,ms:null,blocked:new Set(blocked)};
   by.set(id,e);active.add(a);active.add(b);positions.set(a,p);positions.set(b,q);
   if(!adj.has(a))adj.set(a,[]);adj.get(a).push(e);
  }
  const g={mode:'walking',edges:[...by.values()],active,adj,issues:[],turnAllowed:(a,b)=>by.get(a)?.to===by.get(b)?.from&&!by.get(b)?.blocked.has(a)};
  const route=routeCandidate(g,from,to);
  if(prior&&route.edges?.length)assert.ok(g.turnAllowed(prior,route.edges[0]),'wrong-turn recovery must admit its first turn');
  for(const id of route.edges??[])assert.equal(by.get(id).way,edges.get(id).way);
  // This controlled snap uses an exact graph-node observation, not handset accuracy.
  const p=xy.get(from);const nearest=[...positions].map(([id,q])=>[id,gap(p,q.map(v=>v/1000))]).sort((a,b)=>a[1]-b[1])[0];
  return {route,snap:nearest?.[0]===from&&nearest[1]<.002,ways:new Set([...by.values()].map(e=>e.way)).size};
 }
 const a=candidate(start,end,loaded(pre));
 const b=candidate(wrong.to,end,loaded(post),wrong.id);
 const union=summarize([...receipts.values()]);
 const coarseSets=[demand(xy.get(start),radius,2048),demand(xy.get(wrong.to),radius,2048)];
 const coarse=baseline(coarseSets);
 const sameEncodingCoarse=summarize(sorted(new Set(coarseSets.flatMap(d=>[...d]))).map(k=>{const rs=coarsened.get(k)??[];return {bytes:gzipSync(JSON.stringify(rs)).length,rows:rs.length};}));
 results.push({radius,coarse,sameEncodingCoarse,fine:union,distinctWalkableWaysAfterTurn:b.ways,initialSnap:a.snap,wrongTurnSnap:b.snap,plannedM:a.route.distanceMm/1000||null,rerouteM:b.route.distanceMm/1000||null,rerouteMatchesBaseline:JSON.stringify(b.route.edges)===JSON.stringify(reroute.edges),rerouteCrossesCoarseSeam:(b.route.edges??[]).some(id=>{const e=edges.get(id);return cross(e.from,e.to);}),rerouteCrossesFineSeam:(b.route.edges??[]).some(id=>{const e=edges.get(id);return tiles(ranges(xy.get(e.from),xy.get(e.to),0),128).length>1;})});
}
const chosen=results.find(x=>x.radius===200);
assert.ok(chosen.initialSnap&&chosen.wrongTurnSnap&&chosen.rerouteMatchesBaseline&&chosen.rerouteCrossesCoarseSeam&&chosen.rerouteCrossesFineSeam);
assert.ok(chosen.fine.bytes<chosen.coarse.bytes&&chosen.fine.rows<chosen.coarse.rows);
console.log(JSON.stringify({tools:'GridAtlas walking compiler + routeCandidate',scope:'offline, no browser PSS or physical navigation',candidate:'128 m gzip directed edge chunks, conservative AABB of 200 m point buffer and 100 m route buffer, original weights and forbidden turns',from:start,wrongWay:wrong.way,wrongNode:wrong.to,to:end,fromXY:xy.get(start),wrongXY:xy.get(wrong.to),toXY:xy.get(end),fullPlanM:planned.distanceMm/1000,fullRerouteM:reroute.distanceMm/1000,plannedEdgeIds:planned.edges,rerouteEdgeIds:reroute.edges,drawOnly:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[start,...planned.edges.map(id=>edges.get(id).to)].map(id=>{const {lon,lat}=graph.sourceVertices.get(id);return [lon,lat]})}},cells:[...raw.values()],results},null,2));
