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
 const plan=await federation.planWindow({crs,center,width:5000,signal});
 check(plan.bytes<=16_000_000,'compressed window budget exceeded');
 onProgress({phase:'planned',bytes:plan.bytes,cells:plan.cells.length});
 const nodes=new Map(),ways=new Map(),seen=new Set();
 let rows=0,chars=0;
 for await(const cell of federation.readCells(plan,{signal,order:cells=>kuiperFetchOrder(cells,center)})){
  signal?.throwIfAborted();
  const key=cell.i+'/'+cell.j;check(!seen.has(key),'duplicate cell');seen.add(key);
  for(const row of cell.records){
   if(++rows>400000||(chars+=row.record_json.length)>40_000_000)throw new Error('National Roads: decoded input budget exceeded');
   if(row.record_type!=='nodes'&&row.record_type!=='ways')continue;
   const dest=row.record_type==='nodes'?nodes:ways,old=dest.get(row.osm_id);
   check(old===undefined||old===row.record_json,'conflicting record bytes');
   if(old===undefined)dest.set(row.osm_id,row.record_json);
  }
  onProgress({phase:'decoding',bytes:plan.bytes,cells:seen.size,rows,chars});
 }
 check(seen.size===plan.cells.length,'incomplete cell acquisition');
 const positions=new Map();
 for(const [id,json] of nodes){
  const n=JSON.parse(json);check(n.id===id&&Number.isFinite(n.lon)&&Number.isFinite(n.lat),'invalid node');
  positions.set(id,[n.lon,n.lat]);
 }
 nodes.clear();
 const lo=center.map(x=>x-2500),hi=center.map(x=>x+2500);
 const features=[];let unresolved=0,vertices=0;
 for(const [id,json] of ways){
  signal?.throwIfAborted();
  const w=JSON.parse(json);check(w.id===id,'invalid way ID');
  const tags=w.tags||{};
  if(!highway.test(tags.highway||''))continue;
  if(!Array.isArray(w.nodes)||w.nodes.length<2||w.nodes.some(n=>!positions.has(n))){unresolved++;continue}
  const lines=[];let previous=null;
  for(let k=1;k<w.nodes.length;k++){
   const a=project(crs,positions.get(w.nodes[k-1])),b=project(crs,positions.get(w.nodes[k]));
   check(valid(a)&&valid(b),'projection failed');
   const segment=clip(a,b,lo,hi);
   if(!segment){previous=null;continue}
   const [s,e]=segment.map(p=>unproject(crs,p));
   check(valid(s)&&valid(e),'inverse projection failed');
   const tail=previous?.at(-1);
   if(tail&&Math.hypot(tail[0]-s[0],tail[1]-s[1])<1e-9){previous.push(e);vertices++}
   else{previous=[s,e];lines.push(previous);vertices+=2}
   check(vertices<=250000,'render vertex budget exceeded');
  }
  if(!lines.length)continue;
  const name=tags.name||tags.ref||'Unnamed '+tags.highway;
  features.push({type:'Feature',id:'way/'+id,properties:{name,osm_id:id,type:tags.highway,highway:tags.highway,ref:tags.ref||'',access:tags.access||'unknown',source:'OpenStreetMap contributors · ODbL 1.0'},geometry:lines.length===1?{type:'LineString',coordinates:lines[0]}:{type:'MultiLineString',coordinates:lines}});
 }
 return {collection:{type:'FeatureCollection',features},metrics:{bytes:plan.bytes,rows,chars,vertices,features:features.length,unresolved,missing:plan.missingCells.length,affected:plan.affectedCells.length}};
}
export async function loadNationalRoads({longitude,latitude,crs='EPSG:27700',signal,onProgress}){
 const {default:proj4}=await import('https://cdn.jsdelivr.net/npm/proj4@2.23.0/+esm');
 const project=createCc001Projector(proj4);
 // Invert the same transform numerically using a local finite-difference Jacobian.
 // Proj4 inverse is supplied using the identical CRS definition as the inherited projector.
 const defs={
 'EPSG:27700':'+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
 'EPSG:2157':'+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +units=m'};
 const unproject=(crs,p)=>proj4('EPSG:4326',defs[crs]).inverse(p);
 const center=project(crs,[longitude,latitude]);
 const federation=await openCc001Federation({manifest,signal});
 return collectNationalRoads({federation,crs,center,project,unproject,signal,onProgress});
}
