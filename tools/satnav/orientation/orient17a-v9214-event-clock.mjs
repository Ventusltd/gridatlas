// SPDX-License-Identifier: Apache-2.0
// Normalise event epoch to the integer wall-clock domain used by the GPS/reference gates.
export function createEventClock({now=Date.now,origin=()=>performance.timeOrigin}={}){
 let last=-Infinity,started=-Infinity;
 function reset(){started=now();last=-Infinity;}
 function stamp(event){
  const n=now(),raw=event?.timeStamp;
  if(!Number.isFinite(n)||!Number.isFinite(raw)||raw<0)return null;
  const epoch=raw>1e12?raw:origin()+raw;
  if(!Number.isFinite(epoch)||epoch>=n+1)return null;
  const t=Math.floor(epoch);
  if(t<started||t<=last||n-t>3000)return null;
  last=t;return t;
 }
 return {stamp,reset};
}
