// SPDX-License-Identifier: Apache-2.0
// Controlled Valhalla adapter. No discovery, public demo endpoint, GPS watch or camera ownership.
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
const hash=/^[0-9a-f]{64}$/;
const cap=20000;
export function decodeShape(s){
 if(typeof s!=='string'||!s.length||s.length>400000)throw Error('SHAPE');
 let i=0,lat=0,lon=0;const out=[];
 function delta(){let n=0,shift=0,b;do{if(i>=s.length||shift>30)throw Error('ENCODING');b=s.charCodeAt(i++)-63;if(b<0||b>63)throw Error('ENCODING');n+=(b&31)*2**shift;shift+=5;}while(b&32);return n%2?-(n+1)/2:n/2;}
 while(i<s.length){lat+=delta();lon+=delta();const p=[lon/1e6,lat/1e6];if(!point(p)||out.length>=cap)throw Error('COORDINATE');out.push(p);}
 if(out.length<2)throw Error('SHAPE');return out;
}
export function createRegionalProvider({endpoint,graphRevision,maths,fetcher=globalThis.fetch,origin=globalThis.location?.origin}={}){
 if(!endpoint||!hash.test(graphRevision??'')||!maths||typeof fetcher!=='function'||!origin)return null;
 const url=new URL(endpoint,origin);
 // Same-origin reverse proxy only; no cross-origin disclosure, no URL query or credentials.
 if(url.origin!==origin||url.pathname!=='/satnav-routing/route'||url.search||url.hash||url.username||url.password)return null;
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))return null;
 const metres=(a,b)=>maths.distanceKm(...a,...b)*1000;
 return async req=>{
  const {mode,objective,target,origin:from,revision,requestId,signal}=req;
  if(!point(from)||!point(target)||!['walking','driving'].includes(mode)||!['shortest','fastest'].includes(objective)||(mode==='walking'&&objective!=='shortest'))return {terminal:true};
  const costing=mode==='walking'?'pedestrian':'auto';
  const payload={locations:[from,target].map(([lon,lat])=>({lon,lat,radius:15,search_cutoff:15})),costing,units:'kilometers',costing_options:{[costing]:objective==='shortest'?{shortest:true,disable_hierarchy_pruning:true}:{}},directions_type:'instructions'};
  const res=await fetcher(url.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
  if(!res.ok)return {terminal:[400,401,403,404,422].includes(res.status)};
  if(res.headers.get('X-GridAtlas-Graph-Revision')!==graphRevision)return {terminal:true};
  const len=Number(res.headers.get('content-length')??0);if(len>4_000_000)return {terminal:true};
  const reader=res.body?.getReader();if(!reader)return {terminal:true};
  let size=0;const decoder=new TextDecoder('utf-8',{fatal:true});let raw='';
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4_000_000){await reader.cancel();return {terminal:true};}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
  const trip=JSON.parse(raw)?.trip;
  if(trip?.status!==0||trip.legs?.length!==1||!Number.isFinite(trip.summary?.length)||trip.summary.length<=0)return {terminal:true};
  const coordinates=decodeShape(trip.legs[0].shape);
  // Reject rather than invent a connector to an inaccessible/off-network target.
  if(metres(from,coordinates[0])>15||metres(target,coordinates.at(-1))>15)return {terminal:true};
  if(!coordinates.slice(1).some((p,i)=>metres(p,coordinates[i])>0))return {terminal:true};
  const maneuvers=(trip.legs[0].maneuvers??[]).filter(m=>Number.isInteger(m.begin_shape_index)&&m.begin_shape_index>=0&&m.begin_shape_index<coordinates.length&&typeof m.instruction==='string').map(m=>({index:m.begin_shape_index,instruction:m.instruction.slice(0,300)}));
  return {eligible:true,graphRevision,revision,requestId,mode,objective,geometry:{type:'LineString',coordinates},maneuvers,objectiveVerified:false,accessVerified:false,liveTraffic:false};
 };
}
