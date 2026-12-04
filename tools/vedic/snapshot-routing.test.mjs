import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildRoutingGraph,routeCandidate,weakComponents} from './snapshot-routing.mjs';
const dir=process.argv[2];if(!dir)throw Error('verified fixture required');
const digest=p=>createHash('sha256').update(readFileSync(dir+'/'+p)).digest('hex');
assert.equal(digest('source.osm'),'5eecad95c1fa2b5df5f776eafee23f0cd297f92c437bec393b883a7b397a9bfd');
assert.equal(digest('topology.json'),'50372236298639e6f1d35c9059c755716614b5ddcfa4bd177837514e689ed7d6');
const s=JSON.parse(readFileSync(dir+'/topology.json','utf8'));
let comparisons=0;
for(const mode of ['walking','driving']){
 const g=buildRoutingGraph(s,mode);assert.equal(g.issues.length,0);assert.ok(g.edges.length>0);
 assert.ok(g.quarantined.size>0);
 for(const e of g.edges)assert.ok(!g.quarantined.has(e.id));
 for(const objective of mode==='walking'?['shortest']:['shortest','estimated-fastest']){
 let mapped=0,unavailable=0;
 const w=e=>objective==='shortest'?e.mm:e.ms;
 for(const start of g.active){
  // Independent Bellman-Ford on incoming-edge states; no priority queue or adjacency.
  const d=g.edges.map(e=>e.from===start?w(e):Infinity);
  for(let pass=0;pass<g.edges.length;pass++){let changed=false;
   for(let i=0;i<g.edges.length;i++)if(Number.isFinite(d[i]))for(let j=0;j<g.edges.length;j++){
    const a=g.edges[i],b=g.edges[j];if(a.to===b.from&&g.turnAllowed(a.id,b.id)&&d[i]+w(b)<d[j]){d[j]=d[i]+w(b);changed=true}
   }if(!changed)break;
  }
  for(const end of g.active){
   const oracle=start===end?0:Math.min(Infinity,...d.filter((_,i)=>g.edges[i].to===end));
   const r=routeCandidate(g,start,end,objective);
   assert.equal(r.status==='candidate'?(objective==='shortest'?r.distanceMm:r.estimatedMs):Infinity,oracle);
   comparisons++;
   if(r.status==='candidate'){mapped++;let at=start,last=null,mm=0,ms=0;for(const id of r.edges){const e=g.edges.find(x=>x.id===id);assert.equal(e.from,at);if(last!==null)assert.ok(g.turnAllowed(last,id));at=e.to;last=id;mm+=e.mm;ms+=e.ms??0}assert.equal(at,end);assert.equal(mm,r.distanceMm);if(objective==='estimated-fastest')assert.equal(ms,r.estimatedMs)}
   else{unavailable++;assert.ok(!('edges' in r))}
  }
 }
 console.log(JSON.stringify({mode,objective,edges:g.edges.length,quarantined:g.quarantined.size,components:weakComponents(g),mapped,unavailable}));
 }
}
console.log(JSON.stringify({fixture:'original exact OSM bytes',oracleComparisons:comparisons}));
