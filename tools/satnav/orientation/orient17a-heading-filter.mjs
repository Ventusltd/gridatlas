// SPDX-License-Identifier: Apache-2.0
// Heading filter with persistence-confirmed jumps and decaying accuracy inflation.
const norm=d=>((d%360)+360)%360;
const delta=(a,b)=>norm(a-b+180)-180;
export function createHeadingFilter({tauMs=300,jumpDeg=60,confirmMs=250,confirmDeg=25}={}){
 let value=null,last=-Infinity,pending=null,output=null,snap=null;
 function reset(){value=null;last=-Infinity;pending=null;output=null;snap=null;}
 function inflate(o,t){
  if(!snap)return 0;
  const x=snap.jump*Math.exp(-(t-snap.t)/tauMs);
  if(x<0.01){snap=null;return 0;}
  return x;
 }
 function push(o){
  if(!o||!Number.isFinite(o.timestampMs)){reset();return null;}
  const t=o.timestampMs;
  if(t<=last)return t===last?output:null;
  if(value&&(t-last>3000||value.frame!==o.frame||value.provenance!==o.provenance))reset();
  const dt=t-last;last=t;
  if(!value){value=o;return output=o;}
  const d=delta(o.degrees,value.degrees);
  if(pending||Math.abs(d)>=jumpDeg){
   if(pending&&Math.abs(delta(o.degrees,pending.first.degrees))>confirmDeg){pending=null;}
   if(!pending&&Math.abs(d)>=jumpDeg)pending={first:o,t0:t};
   if(pending){
    if(t-pending.t0>=confirmMs){
     const jump=Math.abs(d);pending=null;value=o;snap={jump,t};
     return output={...o,accuracyDeg:o.accuracyDeg+jump};
    }
    return output=null;
   }
  }
  pending=null;
  const degrees=norm(value.degrees+(1-Math.exp(-dt/tauMs))*d);
  value={...o,degrees};
  return output={...value,accuracyDeg:o.accuracyDeg+Math.abs(delta(o.degrees,degrees))+inflate(o,t)};
 }
 return {push,reset};
}
