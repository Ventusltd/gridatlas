// Reproduce the real-source diagnostic from A01 artifact 16112627521.
// Never sets coverage complete. No GPS, browser publication, or data upload.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {buildRoutingGraph,routeCandidate,weakComponents} from '../vedic/snapshot-routing.mjs';
import {compactGuidance,createWalkingProvider} from './native-guidance.mjs';
import * as maths from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
const directory=process.argv[2];
if(!directory)throw Error('usage: node real-diagnostic.mjs <extracted A01 artifact directory>');
const read=name=>fs.readFileSync(path.join(directory,name));
const sha=b=>createHash('sha256').update(b).digest('hex');
const pinned={
 'source.json':'ef374fb93c3a47023bbe377fe4e365fd9e1e549a6812ee3d57b02843407ad3a4',
 'topology.json':'dbbd23cfb2130a44b24ef65db0e17287044b611e86f4c44b585142523e5fbe61',
 'local-252-88.parquet':'f645e4aac416a491f574cb72d4df30c6ce861582b3b93039a7eaa4b5f1e52210'
};
for(const [name,digest] of Object.entries(pinned))if(sha(read(name))!==digest)throw Error('input digest mismatch: '+name);
const receipt=JSON.parse(read('manifest.json'));
if(receipt.source_sha256!==pinned['source.json']||receipt.parquet.sha256!==pinned['local-252-88.parquet']||
 receipt.tile_i!==252||receipt.tile_j!==88||receipt.source_timestamp!=='2026-12-07T22:41:09Z')throw Error('source receipt mismatch');
const raw=JSON.parse(read('source.json')),topo=JSON.parse(read('topology.json'));
const id=value=>{
 if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('unsafe raw numeric OSM ID');
 const s=String(value);if(!/^[1-9][0-9]*$/.test(s))throw Error('invalid OSM ID');return s;
};
const original=new Map();
for(const e of raw.elements){const k=e.type+'/'+id(e.id);if(original.has(k))throw Error('duplicate raw element');original.set(k,e);}
const maps=Object.fromEntries(['nodes','ways','relations'].map(k=>[k,new Map(topo[k].map(r=>[id(r.id),r]))]));
const normal=e=>{
 if(!e)throw Error('raw dependency unavailable');
 const r={...e,id:id(e.id)};delete r.type;
 if(r.nodes)r.nodes=r.nodes.map(id);
 if(r.members)r.members=r.members.map(m=>({...m,ref:id(m.ref)}));
 return r;
};
const external=new Set();
for(const r of maps.relations.values())for(const m of r.members){
 if(m.type==='way'&&!maps.ways.has(m.ref)){
   const w=normal(original.get('way/'+m.ref));maps.ways.set(w.id,w);external.add(w.id);
   for(const n of w.nodes)if(!maps.nodes.has(n))maps.nodes.set(n,normal(original.get('node/'+n)));
 }
}
if(external.size!==7)throw Error('dependency count mismatch');
for(const w of maps.ways.values())if(!w.nodes.every(n=>maps.nodes.has(n)))throw Error('missing node');
for(const r of maps.relations.values())for(const m of r.members)if(!maps[m.type+'s']?.has(m.ref))throw Error('missing relation dependency');
const source=Object.fromEntries(Object.entries(maps).map(([k,v])=>[k,[...v.values()].sort((a,b)=>a.id.localeCompare(b.id,'en',{numeric:true}))]));
const graph=buildRoutingGraph(source,'walking');
const [s,w,n,e]=receipt.query_bbox_swen;
const inside=p=>p[0]>=w&&p[0]<=e&&p[1]>=s&&p[1]<=n;
const point=id=>{const n=graph.sourceVertices.get(id);return [n.lon,n.lat]};
const stats={nodes:source.nodes.length,ways:source.ways.length,relations:source.relations.length,activeNodes:graph.active.size,eligibleDirectedEdges:graph.edges.length,quarantinedEdges:graph.quarantined.size,issues:graph.issues,components:weakComponents(graph)};
if(graph.issues.length)throw Error('unresolved real source topology');
// Exact public source node identities selected by the first bounded local diagnostic.
// These are archived OSM nodes, not a user's GPS coordinates or suggested walk.
const from='10018099888',to='10082630669';
const result=routeCandidate(graph,from,to,'shortest',{maxStates:20000});
const found=compactGuidance(graph,result,from,to,maths);
if(found.status!=='candidate'||!found.geometry.coordinates.every(inside)||
 new Set(found.maneuvers.map(m=>m.instruction)).size!==2)throw Error('real diagnostic route mismatch');
const blocked=await createWalkingProvider({resolve:async()=>({...found,coverage:{complete:false,revision:receipt.source_sha256},source:'OpenStreetMap contributors · ODbL 1.0'})})({mode:'walking',objective:'shortest',origin:found.geometry.coordinates[0],target:found.geometry.coordinates.at(-1),requestId:1,revision:1});
if(blocked.eligible===true)throw Error('partial sample improperly admitted');
console.log(JSON.stringify({classification:'NON-NAVIGABLE partial-source diagnostic',from,to,
 distanceMm:found.distanceMm,guidanceTotalMm:found.guidanceTotalMm,vertices:found.geometry.coordinates.length,
 expanded:found.expanded,maneuvers:found.maneuvers,providerAdmission:blocked,graph:stats},null,2));
