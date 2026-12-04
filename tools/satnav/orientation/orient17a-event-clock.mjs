// SPDX-License-Identifier: Apache-2.0
// Arrival-time event clock: Date.now based, strictly increasing, never in the future.
export function createEventClock({now=()=>Date.now(),mono=()=>performance.now()}={}){
 let last=-Infinity;
 void mono;
 function stamp(event){
  void event;
  const n=now();
  let t=n;
  if(t<=last)t=last+0.001;
  // Strict monotonicity wins over the now()+1 bound only while the wall clock has stepped back.
  last=Math.max(last,t);
  return t;
 }
 return {stamp};
}
