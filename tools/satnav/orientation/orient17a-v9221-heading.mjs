// SPDX-License-Identifier: Apache-2.0
// V9.221: createReference rejects a non-finite or non-numeric clock instead of
// letting NaN make every freshness comparison false (KUIPER-R01 follow-up).
import {createReference as canonical} from './orient17a-v9212-heading.mjs';
export {eligibleObservation,stableLabel} from './orient17a-v9212-heading.mjs';
export function createReference(){
 const inner=canonical();
 function resolve(o,f,now=Date.now()){
  if(typeof now!=='number'||!Number.isFinite(now)){inner.reset();return null;}
  return inner.resolve(o,f,now);
 }
 return {resolve,reset:inner.reset};
}
