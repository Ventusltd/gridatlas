import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildRoutingGraph,routeCandidate as original} from './snapshot-routing.mjs';
import {routeCandidate as bounded} from './snapshot-routing-r04.mjs';
import {snapshot} from '../satnav/regional/vedic-snapshot-provider-r04.mjs';
const raw=process.argv[2]?readFileSync(process.argv[2]):Buffer.from(await (await fetch(snapshot.url,{credentials:'omit',referrerPolicy:'no-referrer'})).arrayBuffer());
assert.equal(raw.length,snapshot.bytes);
assert.equal(createHash('sha256').update(raw).digest('hex'),snapshot.sha256);
const data=JSON.parse(raw),evidence=[];
for(const mode of ['walking','driving']){
 const graph=buildRoutingGraph(data,mode),nodes=[...graph.active],edgesById=new Map(graph.edges.map(e=>[e.id,e]));
 for(const objective of mode==='walking'?['shortest']:['shortest','estimated-fastest']){
  let comparisons=0,mapped=0;
  const pairs=graph.edges.map(e=>[e.from,e.to]);
  for(let i=0;i<Math.min(nodes.length,80);i++)pairs.push([nodes[i],nodes[(i*97+31)%nodes.length]]);
  for(const [start,end] of pairs){
   const a=original(graph,start,end,objective,{maxStates:20000}),b=bounded(graph,start,end,objective,{maxStates:20000});
   comparisons++;assert.equal(a.status,b.status);
   if(a.status==='candidate'){
    mapped++;assert.equal(a.distanceMm,b.distanceMm);assert.equal(a.estimatedMs,b.estimatedMs);assert.deepEqual(a.edges,b.edges);
    let at=start,last=null;
    for(const id of b.edges){const e=edgesById.get(id);assert.equal(e.from,at);if(last!==null)assert.ok(graph.turnAllowed(last,id));at=e.to;last=id;}
    assert.equal(at,end);
   }else assert.equal(a.reason,b.reason);
  }
  evidence.push({mode,objective,nodes:nodes.length,edges:graph.edges.length,comparisons,mapped});
 }
}
console.log(JSON.stringify(evidence));
