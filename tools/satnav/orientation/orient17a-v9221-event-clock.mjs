// SPDX-License-Identifier: Apache-2.0
// V9.221 compass event clock. Output domain: browser MONOTONIC milliseconds
// (the performance.now()/Event.timeStamp clock). It never reads Date.now(),
// so a wall-clock step (manual time change, NTP step, timezone/DST bugs)
// cannot reorder, freeze or falsely refresh compass samples.
// V9.219 converted to wall time at stamp time; after a backward wall step its
// last-accepted watermark lay in the "future" and every new sample was
// rejected until the wall clock caught up.
export function createEventClock({monotonic=()=>performance.now(),wall=Date.now,maxAgeMs=3000,futureToleranceMs=1}={}){
 let last=-Infinity,started=-Infinity;
 function reset(){started=monotonic();last=-Infinity;}
 function stamp(event){
  const m=monotonic(),raw=event?.timeStamp;
  if(!Number.isFinite(m)||!Number.isFinite(raw)||raw<0)return null;
  let t=raw;
  // Legacy engines stamp events in epoch ms. Measure the age in that (wall)
  // domain at once and re-express it in the monotonic domain.
  if(raw>1e12){const w=wall();if(!Number.isFinite(w))return null;t=m-(w-raw);}
  if(!Number.isFinite(t)||t>m+futureToleranceMs)return null; // future in its own domain
  t=Math.min(t,m);
  if(t<started||t<=last||m-t>maxAgeMs)return null;
  last=t;return t;
 }
 return {stamp,reset,now:monotonic};
}
// Convert a monotonic sample time into the wall/epoch domain for consumers
// that compare against Date.now() in the same call (WMM date, freshness gates
// shared with GPS). The age is measured monotonically; only "now" is wall.
export function toWall(monoMs,{monotonic=()=>performance.now(),wall=Date.now}={}){
 const m=monotonic(),w=wall();
 if(!Number.isFinite(monoMs)||!Number.isFinite(m)||!Number.isFinite(w))return null;
 const age=m-monoMs;
 return age<0?null:{wallMs:w-age,nowMs:w,ageMs:age};
}
