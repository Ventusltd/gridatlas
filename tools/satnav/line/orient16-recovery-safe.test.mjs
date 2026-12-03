import assert from 'node:assert/strict';
import {createRecovery} from './orient16-recovery-safe.mjs';
const maths={distanceKm:(a,b,c,d)=>Math.hypot(c-a,d-b)*100,initialBearingDeg:()=>90,distanceToSegmentKm:(x,y,a,b,c,d)=>{const t=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));return {t,foot:[a+t*(c-a),b+t*(d-b)],km:Math.hypot(x-a-t*(c-a),y-b-t*(d-b))*100}}};
let assertions=0;const eq=(a,b)=>{assert.deepEqual(a,b);assertions++};const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
for(const mode of ['walking','driving']){
 let t=100000,calls=0;
 const c=createRecovery({maths,clock:()=>t,cooldownMs:0,maxAttempts:3,provider:async req=>{calls++;return {...req,eligible:true,graphRevision:'fixture',geometry:{type:'LineString',coordinates:[req.origin,[.01,0]]}}}});
 c.setJourney({mode,target:[.002,0]});c.start();c.ingest({longitude:0,latitude:0,accuracyM:4,timestampMs:t});await settle();eq(c.snapshot().status,'unavailable');eq(c.snapshot().geometry,null);
 for(let i=0;i<100;i++){t++;c.tick();await settle()}eq(calls,1);eq(c.snapshot().instruction,null);
 let attempts=0;const r=createRecovery({maths,clock:()=>t,cooldownMs:0,maxAttempts:3,provider:async()=>{attempts++;throw Error('fixture transient')}});
 r.setJourney({mode,target:[.002,0]});r.start();r.ingest({longitude:0,latitude:0,accuracyM:4,timestampMs:t});await settle();
 for(let i=0;i<100;i++){t++;r.tick();await settle()}eq(attempts,3);eq(r.snapshot().status,'retry-exhausted');eq(r.snapshot().geometry,null);
}
console.log(JSON.stringify({suite:'ORIENT-16 endpoint/retry',assertions,status:'PASS'}));

for(const [metres,accuracy,want] of [[0,4,null],[2,4,null],[4,4,null],[5,4,90],[25,30,null],[31,30,90]]){
 const c=createRecovery({maths,clock:()=>100000});c.setJourney({mode:'direct',target:[metres/100000,0]});c.start();c.ingest({longitude:0,latitude:0,accuracyM:accuracy,timestampMs:100000});eq(c.snapshot().instruction.bearingDeg,want);
}
console.log(JSON.stringify({suite:'ORIENT-16 recovery near-target boundary',assertions:6,status:'PASS'}));
