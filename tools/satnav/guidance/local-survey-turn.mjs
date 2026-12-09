// SPDX-License-Identifier: Apache-2.0
// Local survey plan geometry only; never infer a path, legal access or a road manoeuvre.
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
export function plannedSurveyTurn({from,targets,guidance,maths}={}){
 if(guidance?.status!=='guiding'||!Number.isSafeInteger(guidance.targetIndex)||!Number.isFinite(guidance.distanceM)||guidance.distanceM<0||!Array.isArray(targets))return null;
 const i=guidance.targetIndex;
 if(i<0||i>=targets.length-1||!maths?.distanceKm||!maths?.initialBearingDeg)return null;
 const a=i===0?from:targets[i-1]?.coordinate,b=targets[i]?.coordinate,c=targets[i+1]?.coordinate;
 if(![a,b,c].every(point))return null;
 const incoming=maths.distanceKm(...a,...b)*1000,outgoing=maths.distanceKm(...b,...c)*1000;
 if(!Number.isFinite(incoming)||!Number.isFinite(outgoing)||Math.min(incoming,outgoing)<5||Math.abs(a[0]-b[0])>180||Math.abs(b[0]-c[0])>180)return null;
 // Incoming bearing at the actual waypoint, not the initial bearing at a distant origin.
 const x=(maths.initialBearingDeg(...b,...a)+180)%360,y=maths.initialBearingDeg(...b,...c);
 if(!Number.isFinite(x)||!Number.isFinite(y))return null;
 const delta=((y-x+540)%360)-180;
 const label=Math.abs(delta)>=150?'Planned reversal':Math.abs(delta)<=25?'Continue along plan':delta>0?'Planned right turn':'Planned left turn';
 return {label,distanceM:guidance.distanceM,waypointIndex:i,angleDeg:delta,scope:'survey-plan-only'};
}
