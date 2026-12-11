// SPDX-License-Identifier: Apache-2.0
import {openCc001Federation} from './cc001-federation-provider.mjs';
import {createCc001Projector} from './cc001-projector.mjs';
import {kuiperFetchOrder} from './cc001-route-provider.mjs';
const manifest = Object.freeze({
 url:'https://raw.githubusercontent.com/Ventusltd/data-federation-map-for-globalgrid2050-all-repos/71025d235b72c3382b08753cff373a7007263dc1/data/federation_map/datasets/cc001-roads/generation=a9e6816c7a20/manifest.json',
 bytes:65138,sha256:'f8f374d3c04bfa97b3b3f1c63522b36ea4579b08080da4ea920709d79c18b48e'
});
const highway = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|service|track|footway|path|cycleway|pedestrian|steps|bridleway|road|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/;
const check=(ok,msg)=>{if(!ok)throw new Error('National Roads: '+msg)};
const valid=pt=>Array.isArray(pt)&&pt.length===2&&pt.every(Number.isFinite);
// Store canonical UTF-8 bytes in bounded slabs. Retaining decoder strings
// can pin whole Parquet pages; indexed offsets keep exact duplicate checks
// without keeping decoded row objects or their backing strings alive.
function recordStore(){
 const blockSize=1<<20,maxBytes=64*blockSize;
 const encoder=new TextEncoder(),decoder=new TextDecoder();
 const offsets=new Uint32Array(400_000),lengths=new Uint32Array(400_000);
 const blocks=[];
 let total=0,next=0;
 function visit(offset,length,fn){
  let done=0;
  while(done<length){
   const slot=Math.floor(offset/blockSize),start=offset%blockSize;
   const size=Math.min(length-done,blockSize-start);
   if(fn(slot,start,size,done)===false)return false;
   offset+=size;done+=size;
  }
  return true;
 }
 return {
  put(value){
   const bytes=encoder.encode(value),offset=total;
   check(total+bytes.length<=maxBytes && next<offsets.length,'canonical UTF-8 byte budget exceeded');
   visit(offset,bytes.length,(slot,start,size,done)=>{
    (blocks[slot]??=new Uint8Array(blockSize)).set(bytes.subarray(done,done+size),start);
   });
   const id=next++;offsets[id]=offset;lengths[id]=bytes.length;total+=bytes.length;
   return id;
  },
  equal(id,value){
   const bytes=encoder.encode(value);
   return lengths[id]===bytes.length&&visit(offsets[id],bytes.length,(slot,start,size,done)=>{
    for(let i=0;i<size;i++)if(blocks[slot][start+i]!==bytes[done+i])return false;
   });
  },
  text(id){
   const offset=offsets[id],length=lengths[id],start=offset%blockSize;
   if(start+length<=blockSize)return decoder.decode(blocks[Math.floor(offset/blockSize)].subarray(start,start+length));
   const bytes=new Uint8Array(length);
   visit(offset,length,(slot,start,size,done)=>bytes.set(blocks[slot].subarray(start,start+size),done));
   return decoder.decode(bytes);
  }
 };
}

// Liang–Barsky clipping in the producer CRS; preserve the original way ID.
function clip(a,b,lo,hi){
 let t0=0,t1=1;
 for(let i=0;i<2;i++){
  const d=b[i]-a[i];
  if(!d){if(a[i]<lo[i]||a[i]>hi[i])return null;continue}
  let u=(lo[i]-a[i])/d,v=(hi[i]-a[i])/d;
  if(u>v)[u,v]=[v,u];
  t0=Math.max(t0,u);t1=Math.min(t1,v);
  if(t0>=t1)return null;
 }
 return [t0,t1].map(t=>a.map((x,i)=>x+t*(b[i]-x)));
}
export async function collectNationalRoads({federation,crs,center,project,unproject,signal,onProgress=()=>{}}){
 check(valid(center),'invalid centre');
 // VEDIC requires exact millimetre-aligned window bounds. Clip to the same centre.
 center=center.map(m=>Math.round(m*1000)/1000);
 const plan=await federation.planWindow({crs,center,width:5000,signal});
 check(plan.bytes<=16_000_000,'compressed window budget exceeded');
 onProgress({phase:'planned',bytes:plan.bytes,cells:plan.cells.length});
 const nodes=new Map(),ways=new Map(),seen=new Set(),pending=new Set(),records=recordStore();
 const lo=center.map(x=>x-2500),hi=center.map(x=>x+2500);
 const features=[];
 let rows=0,chars=0,unresolved=0,vertices=0;
 // Each cell normally carries all of its way references. Keep exact source
 // strings for cross-cell integrity, but discard decoded/projection scratch
 // after every cell. Revisit only ways whose references arrive in later cells.
 function render(id,cache,localNodes=new Map(),json=records.text(ways.get(id))){
  signal?.throwIfAborted();
  const w=JSON.parse(json);check(w.id===id,'invalid way ID');
  const tags=w.tags||{};
  if(!highway.test(tags.highway||''))return true;
  if(!Array.isArray(w.nodes)||w.nodes.length<2||w.nodes.some(n=>!nodes.has(n)))return false;
  function xy(nodeId){
   if(!cache.has(nodeId)){
    let ll=localNodes.get(nodeId);
    if(!ll){
     const n=JSON.parse(records.text(nodes.get(nodeId)));
     check(n.id===nodeId&&Number.isFinite(n.lon)&&Number.isFinite(n.lat),'invalid node');
     ll=[n.lon,n.lat];
    }
    const point=project(crs,ll);
    check(valid(point),'projection failed');
    cache.set(nodeId,point);
   }
   return cache.get(nodeId);
  }
  const lines=[];let previous=null,endNode=null;
  for(let k=1;k<w.nodes.length;k++){
   const from=w.nodes[k-1],to=w.nodes[k],a=xy(from),b=xy(to);
   const segment=clip(a,b,lo,hi);
   if(!segment){previous=null;endNode=null;continue}
   const [start,end]=segment;
   const startInside=start[0]===a[0]&&start[1]===a[1];
   const sameNode=previous&&endNode===from&&startInside;
   const s=sameNode?previous.at(-1):unproject(crs,start),e=unproject(crs,end);
   check(valid(s)&&valid(e),'inverse projection failed');
   const tail=previous?.at(-1);
   if(tail&&Math.hypot(tail[0]-s[0],tail[1]-s[1])<1e-9){previous.push(e);vertices++}
   else{previous=[s,e];lines.push(previous);vertices+=2}
   endNode=end[0]===b[0]&&end[1]===b[1]?to:null;
   check(vertices<=250000,'render vertex budget exceeded');
  }
  if(lines.length){
   const name=tags.name||tags.ref||'Unnamed '+tags.highway;
   features.push({type:'Feature',id:'way/'+id,properties:{name,osm_id:id,type:tags.highway,highway:tags.highway,ref:tags.ref||'',access:tags.access||'unknown',source:'OpenStreetMap contributors · ODbL 1.0'},geometry:lines.length===1?{type:'LineString',coordinates:lines[0]}:{type:'MultiLineString',coordinates:lines}});
  }
  return true;
 }
 for await(const cell of federation.readCells(plan,{signal,order:cells=>kuiperFetchOrder(cells,center)})){
  signal?.throwIfAborted();
  const key=cell.i+'/'+cell.j;check(!seen.has(key),'duplicate cell');seen.add(key);
  const addedWays=[],localNodes=new Map();
  for(const row of cell.records){
   if(++rows>400000||(chars+=row.record_json.length)>40_000_000)throw new Error('National Roads: decoded input budget exceeded');
   if(row.record_type!=='nodes'&&row.record_type!=='ways')continue;
   const dest=row.record_type==='nodes'?nodes:ways,old=dest.get(row.osm_id);
   check(old===undefined||records.equal(old,row.record_json),'conflicting record bytes');
   if(row.record_type==='nodes'){
    const n=JSON.parse(row.record_json);
    check(n.id===row.osm_id&&Number.isFinite(n.lon)&&Number.isFinite(n.lat),'invalid node');
    localNodes.set(row.osm_id,[n.lon,n.lat]);
   }else if(old===undefined)addedWays.push([row.osm_id,row.record_json]);
   if(old===undefined)dest.set(row.osm_id,records.put(row.record_json));
  }
  const projected=new Map();
  for(const [id,json] of addedWays)if(!render(id,projected,localNodes,json))pending.add(id);
  onProgress({phase:'decoding',bytes:plan.bytes,cells:seen.size,rows,chars});
 }
 check(seen.size===plan.cells.length,'incomplete cell acquisition');
 for(const id of pending)if(!render(id,new Map()))unresolved++;
 signal?.throwIfAborted();
 return {collection:{type:'FeatureCollection',features},metrics:{bytes:plan.bytes,rows,chars,vertices,features:features.length,unresolved,missing:plan.missingCells.length,affected:plan.affectedCells.length}};
}
export async function loadNationalRoads({longitude,latitude,crs='EPSG:27700',signal,onProgress}){
 const {default:proj4}=await (typeof process!=='undefined'&&process.versions?.node ? import('proj4') : import('https://cdn.jsdelivr.net/npm/proj4@2.23.0/+esm'));
 const project=createCc001Projector(proj4);
 // Invert with the same CRS definition used to produce the coordinates.
 const defs={
 'EPSG:27700':'+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
 'EPSG:2157':'+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +units=m'};
 check(Object.hasOwn(defs,crs),'unsupported coordinate system');
 const inverse=proj4('EPSG:4326',defs[crs]);
 const unproject=(_,p)=>inverse.inverse(p);
 const center=project(crs,[longitude,latitude]);
 const federation=await openCc001Federation({manifest,signal});
 return collectNationalRoads({federation,crs,center,project,unproject,signal,onProgress});
}
