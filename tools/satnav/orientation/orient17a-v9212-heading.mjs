// SPDX-License-Identifier: Apache-2.0
// Strict V9.211 acquisition boundary. No GPS-course substitution.
import {magneticToTrue} from './wmm2025.mjs';
import {deviceHeading} from './heading.mjs';
const norm=d=>((d%360)+360)%360;
const delta=(a,b)=>norm(a-b+180)-180;
export function eligibleObservation(event,frame,t){
 if(!Number.isFinite(event.beta)||!Number.isFinite(event.gamma)||Math.abs(event.beta)>=90||Math.abs(event.gamma)>90)return null;
 if(typeof event.webkitCompassHeading!=='number'||!Number.isFinite(event.webkitCompassAccuracy)||event.webkitCompassAccuracy<=0||event.webkitCompassAccuracy>25)return null;
 const o=deviceHeading(event,frame);
 return o?.reference==='magnetic'?{...o,accuracyDeg:event.webkitCompassAccuracy,timestampMs:t,frame,provenance:'webkit-magnetic'}:null;
}
export function createHeadingFilter(){
 let value=null,last=-Infinity,pending=null,output=null;
 function reset(){value=null;last=-Infinity;pending=null;output=null;}
 function push(o){
  if(!o||!Number.isFinite(o.timestampMs)){reset();return null;}
  const t=o.timestampMs;
  if(t<=last)return t===last?output:null;
  if(value&&(t-last>3000||value.frame!==o.frame||value.provenance!==o.provenance))reset();
  const dt=t-last;last=t;
  if(!value){value=o;return output=o;}
  const d=delta(o.degrees,value.degrees);
  if(Math.abs(d)>=60){
   if(!pending||Math.abs(delta(o.degrees,pending.degrees))>25||t-pending.timestampMs>1000){pending=o;return output=null;}
   pending=null;value=o;return output=o;
  }
  pending=null;
  const degrees=norm(value.degrees+(1-Math.exp(-dt/300))*d);
  value={...o,degrees};
  return output={...value,accuracyDeg:o.accuracyDeg+Math.abs(delta(o.degrees,degrees))};
 }
 return {push,reset};
}
export function createReference(){
 let key=null,result=null;
 function reset(){key=null;result=null;}
 function resolve(o,f,now=Date.now()){
  if(!o||o.reference!=='magnetic'||o.provenance!=='webkit-magnetic'||!Number.isFinite(o.timestampMs)||o.timestampMs>now||now-o.timestampMs>3000||
   !Number.isFinite(f?.latitude)||Math.abs(f.latitude)>90||!Number.isFinite(f.longitude)||Math.abs(f.longitude)>180||
   !Number.isFinite(f.timestampMs)||f.timestampMs>now||now-f.timestampMs>10000||!Number.isFinite(f.accuracyM)||f.accuracyM<=0||f.accuracyM>30||
   !Number.isFinite(o.accuracyDeg)||o.accuracyDeg<=0||o.accuracyDeg>25||o.disturbed===true){reset();return null;}
  const altitude=f.altitudeM??f.altitude,accuracy=f.altitudeAccuracyM;
  if(altitude!=null&&(!Number.isFinite(altitude)||altitude<-1000||altitude>850000)){reset();return null;}
  const assumed=altitude==null||!Number.isFinite(accuracy)||accuracy<=0||accuracy>500;
  const altitudeKm=assumed?0:altitude/1000;
  const k=JSON.stringify([o.timestampMs,o.degrees,o.accuracyDeg,f.latitude,f.longitude,altitudeKm,assumed]);
  if(k===key)return result;
  const {heading,declination}=magneticToTrue(o,{latitude:f.latitude,longitude:f.longitude,altitudeKm},{when:o.timestampMs});
  result=heading&&declination?.zone==='normal'?{...heading,source:{...heading.source,altitudeAssumed:assumed}}:null;
  key=k;return result;
 }
 return {resolve,reset};
}
export function stableLabel(g,previous){
 if(!Number.isFinite(g.relativeDeg))return g.label;
 const r=g.relativeDeg,a=Math.abs(r);
 if(previous==='Ahead'&&a<=27.5)return 'Ahead';
 if(previous==='Behind'&&a>=152.5)return 'Behind';
 if((previous==='Left'&&r<0||previous==='Right'&&r>0)&&a>17.5&&a<162.5)return previous;
 return g.label;
}
