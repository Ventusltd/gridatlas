// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A safe spherical geometry (GridAtlas radius), proximity and reference boundary.
export function geometry(fix,target,now=Date.now()){
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
 const pos=[fix?.longitude,fix?.latitude];
 if(!point(pos)||!point(target)||!Number.isFinite(now)||!Number.isFinite(fix?.timestampMs)||fix.timestampMs>now||now-fix.timestampMs>10000||!Number.isFinite(fix.accuracyM)||fix.accuracyM<=0||fix.accuracyM>30)return {distanceM:null,bearingDeg:null,reason:"GPS uncertain"};
 const rad=Math.PI/180,R=6378137;
 const vector=([x,y])=>[Math.cos(y*rad)*Math.cos(x*rad),Math.cos(y*rad)*Math.sin(x*rad),Math.sin(y*rad)];
 const a=vector(pos),b=vector(target),dot=a.reduce((s,v,i)=>s+v*b[i],0);
 const cross=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const central=Math.atan2(Math.hypot(...cross),dot),distanceM=R*central;
 const base={distanceM,bearingDeg:null,accuracyM:fix.accuracyM};
 if(distanceM<=fix.accuracyM)return {...base,reason:"Within GPS uncertainty"};
 if(Math.abs(pos[1])===90||Math.PI-central<=Math.max(1e-10,fix.accuracyM/R))return {...base,reason:"Bearing singular"};
 const x=pos[0]*rad,y=pos[1]*rad;
 const east=-Math.sin(x)*b[0]+Math.cos(x)*b[1];
 const north=-Math.sin(y)*Math.cos(x)*b[0]-Math.sin(y)*Math.sin(x)*b[1]+Math.cos(y)*b[2];
 if(Math.hypot(east,north)<1e-12)return {...base,reason:"Bearing singular"};
 return {...base,bearingDeg:(Math.atan2(east,north)/rad+360)%360,reason:null};
}

export function createArrival({radiusM=15,maxGapMs=2500,minSpanMs=2000}={}){
 let samples=[],last=-Infinity,identity=null;
 function reset(){samples=[];last=-Infinity;identity=null;}
 function observe({fix,metrics,key,now=Date.now(),eligible=true}){
  if(key!==identity){reset();identity=key;}
  if(!eligible||!Number.isFinite(fix?.timestampMs)||!Number.isFinite(now)||fix.timestampMs>now||now-fix.timestampMs>10000||!Number.isFinite(fix.accuracyM)||fix.accuracyM<=0||!Number.isFinite(metrics?.distanceM)||metrics.distanceM<0||metrics.distanceM+fix.accuracyM>radiusM){samples=[];return false;}
  const t=fix.timestampMs;
  if(t<last){samples=[];return false;}
  if(t===last)return samples.length>=3&&samples.at(-1)-samples[0]>=minSpanMs;
  if(t-last>maxGapMs)samples=[];
  last=t;
  // Keep the first fix of the uninterrupted run and the latest two. A legal
  // 2500 ms cadence must not lose its first fix; memory remains bounded.
  samples.push(t);if(samples.length>3)samples.splice(1,1);
  return samples.length>=3&&t-samples[0]>=minSpanMs;
 }
 return {observe,reset};
}

export function relativeGuidance(metrics,heading,now=Date.now()){
 const result={distanceM:metrics?.distanceM??null,relativeDeg:null,label:"Direction uncertain"};
 if(!Number.isFinite(metrics?.bearingDeg)||!Number.isFinite(metrics?.accuracyM)||!Number.isFinite(metrics?.distanceM)||metrics.distanceM<=metrics.accuracyM)return {...result,reason:metrics?.reason??"Bearing unavailable"};
 if(heading?.reference!=="true"||!Number.isFinite(heading.degrees)||heading.degrees<0||heading.degrees>=360||!Number.isFinite(heading.accuracyDeg)||heading.accuracyDeg<0||heading.accuracyDeg>25||!Number.isFinite(heading.timestampMs)||heading.timestampMs>now||now-heading.timestampMs>3000||heading.disturbed===true)return {...result,reason:"Heading reference, accuracy or freshness unverified"};
 const uncertainty=Math.asin(Math.min(1,metrics.accuracyM/metrics.distanceM))*180/Math.PI+heading.accuracyDeg;
 if(uncertainty>45)return {...result,reason:"Combined bearing uncertainty"};
 const r=((metrics.bearingDeg-heading.degrees+540)%360)-180;
 const label=Math.abs(r)<=22.5?"Ahead":Math.abs(r)>=157.5?"Behind":r>0?"Right":"Left";
 return {...result,relativeDeg:r,label,uncertaintyDeg:uncertainty,reason:null};
}
