import assert from 'node:assert/strict';
import {createRecovery} from './orient16-recovery-safe-rn16.mjs';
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

 // CC-001 M10: first provider invocation after Stop/new destination must use
 // explicit current observation, never a retained origin from the previous trip.
const originBefore=[-1.2397397,51.7654385], originNow=[-0.1259363,53.5402844];
const targetBefore=[-1.2388289,51.7652591], targetNow=[-0.1268648,53.5405183];
const obs=(p,t,accuracyM=4)=>({longitude:p[0],latitude:p[1],accuracyM,timestampMs:t});
let originAssertions=0;
const check=(a,b,label)=>{assert.deepEqual(a,b,label);originAssertions++};
for(const mode of ['walking','driving']){
 for(const scenario of ['fresh','identical','conflicting','older','stale','future','inaccurate','invalid-coordinate','invalid-time','missing','legacy']){
  let t=100000;const requests=[];
  const c=createRecovery({maths,clock:()=>t,cooldownMs:0,provider:async req=>{requests.push(req);return {terminal:true}}});
  const label=mode+'/'+scenario;
  const old=obs(originBefore,t);
  c.setJourney({mode,target:targetBefore});c.start();c.ingest(old);await settle();
  check(requests.length,1,label+' first journey');
  check(requests[0].origin,originBefore,label+' first origin');
  c.stop();c.setJourney({mode,target:targetNow});t+=100;
  let sample, expected=null;
  switch(scenario){
   case 'fresh': sample=obs(originNow,t);expected=originNow;break;
   case 'identical': sample={...old};expected=originBefore;break;
   case 'conflicting': sample=obs(originNow,old.timestampMs);break;
   case 'older': sample=obs(originNow,old.timestampMs-1);break;
   case 'stale': t+=12000;sample=obs(originNow,t-11000);break;
   case 'future': sample=obs(originNow,t+1000);break;
   case 'inaccurate': sample=obs(originNow,t,100);break;
   case 'invalid-coordinate': sample=obs([181,0],t);break;
   case 'invalid-time': sample=obs(originNow,NaN);break;
   case 'missing': sample=undefined;break;
   case 'legacy': expected=originBefore;break;
  }
  if(scenario==='legacy')c.start();else c.start(sample);
  await settle();
  if(expected===null){
   check(requests.length,1,label+' must not invoke provider on unusable prime');
   check(c.snapshot().status,'waiting-gps',label+' waits for usable GPS');
   check(c.snapshot().geometry,null,label+' no retained route');
   t+=1;c.ingest(obs(originNow,t));await settle();expected=originNow;
  }
  check(requests.length,2,label+' exactly one second-journey request');
  check(requests[1].origin,expected,label+' first provider origin');
  check(requests[1].target,targetNow,label+' new destination');
  check(requests[1].revision,requests[0].revision+1,label+' new revision');
  check(requests[1].requestId,requests[0].requestId+1,label+' no hidden stale request');
 }
}
console.log(JSON.stringify({suite:'CC001 M10 permanent origin regression',cases:22,assertions:originAssertions,status:'PASS'}));
