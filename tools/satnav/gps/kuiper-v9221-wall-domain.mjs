// SPDX-License-Identifier: Apache-2.0
// V9.221: detects a BACKWARD wall-clock step between two observations by
// watching the offset Date.now()-performance.now() (the monotonic clock never
// steps). Epoch-domain watermarks (notBefore, last sample) are re-expressed in
// the new wall domain by adding the returned (negative) delta, so the ordering
// they protect survives the step instead of freezing navigation.
// Slow drift updates the baseline continuously; forward steps and sleep
// (monotonic pause) need no correction because they cannot reorder samples.
import {WALL_STEP_MS} from './kuiper-v9221-fix-order.mjs';
export function createWallDomain({wall=Date.now,monotonic=()=>performance.now(),stepMs=WALL_STEP_MS}={}){
 let base=null;
 function shift(){
  const o=wall()-monotonic();
  if(!Number.isFinite(o))return 0;
  if(base===null){base=o;return 0;}
  const d=o-base;base=o;
  return d< -stepMs?d:0;
 }
 return {shift};
}
