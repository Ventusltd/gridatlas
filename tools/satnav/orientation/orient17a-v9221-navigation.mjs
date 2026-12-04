// SPDX-License-Identifier: Apache-2.0
// V9.221 navigation boundary: KUIPER-R01 guards folded into the canonical
// relativeGuidance (no wrapper, no second controller). geometry() and
// createArrival() are re-exported unchanged from V9.212.
import {relativeGuidance as canonical} from './orient17a-v9212-navigation.mjs';
export {geometry,createArrival} from './orient17a-v9212-navigation.mjs';
const MAX_GPS_ACCURACY_M=30; // identical to geometry(); not changed
export function relativeGuidance(metrics,heading,now=Date.now()){
 const valid=Number.isFinite(now)&&typeof now==='number'
  &&Number.isFinite(metrics?.bearingDeg)&&metrics.bearingDeg>=0&&metrics.bearingDeg<360
  &&Number.isFinite(metrics?.accuracyM)&&metrics.accuracyM>0&&metrics.accuracyM<=MAX_GPS_ACCURACY_M
  &&Number.isFinite(metrics?.distanceM)&&metrics.distanceM>0;
 if(!valid){
  const d=metrics?.distanceM;
  return {distanceM:Number.isFinite(d)&&d>=0?d:null,relativeDeg:null,label:'Direction uncertain',reason:metrics?.reason??'Invalid geometry or clock'};
 }
 return canonical(metrics,heading,now);
}
