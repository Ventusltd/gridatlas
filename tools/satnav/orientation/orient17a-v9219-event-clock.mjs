// SPDX-License-Identifier: Apache-2.0
// V9.219 event clock. Measures sensor age inside the event's own clock domain,
// then expresses it in the integer wall-clock domain used by the GPS/reference
// gates. V9.214 compared performance.timeOrigin+timeStamp directly against
// Date.now(); those are separate clocks whose sub-millisecond offset (and
// long-run drift) made fresh samples look "future" and silently dropped them.
export function createEventClock({now=Date.now,monotonic=()=>performance.now(),maxAgeMs=3000,futureToleranceMs=1}={}){
 let last=-Infinity,started=-Infinity;
 function reset(){started=now();last=-Infinity;}
 function stamp(event){
  const n=now(),raw=event?.timeStamp;
  if(!Number.isFinite(n)||!Number.isFinite(raw)||raw<0)return null;
  let age;
  if(raw>1e12)age=n-raw; // Legacy epoch stamp: already in the wall-clock domain.
  else{const m=monotonic();if(!Number.isFinite(m))return null;age=m-raw;}
  // Genuinely future-stamped in its own domain: reject. Within tolerance is rounding.
  if(!Number.isFinite(age)||age<-futureToleranceMs)return null;
  const t=Math.floor(n-Math.max(0,age));
  if(t<started||t<=last||n-t>maxAgeMs)return null;
  last=t;return t;
 }
 return {stamp,reset};
}
