// SPDX-License-Identifier: Apache-2.0
// Additive R01 candidate; not wired into a numbered release.
import {relativeGuidance} from './orient17a-v9212-navigation.mjs';
export function checkedGuidance(metrics,heading,now=Date.now()){
 if(!Number.isFinite(now)||!Number.isFinite(metrics?.bearingDeg)||metrics.bearingDeg<0||metrics.bearingDeg>=360||!Number.isFinite(metrics?.accuracyM)||metrics.accuracyM<=0||metrics.accuracyM>30||!Number.isFinite(metrics?.distanceM)||metrics.distanceM<=0)
  return {distanceM:Number.isFinite(metrics?.distanceM)&&metrics.distanceM>=0?metrics.distanceM:null,relativeDeg:null,label:"Direction uncertain",reason:metrics?.reason??"Invalid geometry or clock"};
 return relativeGuidance(metrics,heading,now);
}
