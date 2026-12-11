// SPDX-License-Identifier: Apache-2.0
// V9.221 GPS ordering watermark. Geolocation timestamps are Unix-epoch
// (EpochTimeStamp) and are compared with Date.now() by every freshness gate,
// so ordering stays in the epoch domain. A backward wall-clock STEP is
// detected in the monotonic domain: the offset Date.now()-performance.now()
// falls. Without this, R02's `timestamp <= lastFixMs` watermark rejected every
// fix until the wall clock regained the pre-step value (GPS frozen).
// Forward steps and sleep (monotonic pause) only raise the offset: no reset.
export const WALL_STEP_MS=1000; // smallest backward step treated as a discontinuity
export function createFixOrder({wall=Date.now,monotonic=()=>performance.now(),stepMs=WALL_STEP_MS,maxAgeMs=10000}={}){
 let last=-Infinity,offset=null;
 const currentOffset=()=>wall()-monotonic();
 function admit(ts){
  if(!Number.isFinite(ts))return true; // left to the canonical field-state gate, as in R02
  if(ts>last)return true;
  const now=wall(),o=currentOffset();
  // Only a fresh reading in the CURRENT wall domain may clear the watermark.
  if(offset!==null&&Number.isFinite(o)&&o<offset-stepMs&&ts<=now&&now-ts<=maxAgeMs){last=-Infinity;offset=null;return true;}
  return false;
 }
 function commit(ts){last=ts;offset=currentOffset();}
 function reset(){last=-Infinity;offset=null;}
 return {admit,commit,reset,last:()=>last};
}
