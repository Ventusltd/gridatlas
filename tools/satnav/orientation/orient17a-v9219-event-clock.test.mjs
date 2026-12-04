// V9.219 event-clock regression: reproduces the V9.214 cross-domain defect
// observed in CI run 47265051988 (Chromium, line 237) and proves the repair.
import assert from 'node:assert/strict';
import {createEventClock as legacyClock} from './orient17a-v9214-event-clock.mjs';
import {createEventClock} from './orient17a-v9219-event-clock.mjs';
let checks=0;
const ok=(v,m)=>{assert.ok(v,m);checks++;};
const eq=(a,b,m)=>{assert.equal(a,b,m);checks++;};

// Model: a page whose monotonic clock (timeOrigin+performance.now) runs a
// fraction of a millisecond ahead of integer Date.now(), as measured in
// Chromium (median +0.4..0.5 ms, max +1.0 ms over 1,600 samples).
for(const skew of [0,.1,.4,.5,.9,1,1.5,25,-.5,-40]){
 for(const frac of [0,.1,.5,.6,.95]){
  const wall=1800000000000+frac;           // true wall time (ms, fractional)
  const origin=1799999990000;              // reported performance.timeOrigin
  const perfNow=wall-origin+skew;          // monotonic reading at the same instant
  const event={timeStamp:perfNow-.05};     // sample created 50 µs before handling
  let resetting=true;
  const now=()=>Math.floor(wall)-(resetting?100:0); // compass activated 100 ms earlier
  const fixed=createEventClock({now,monotonic:()=>perfNow});fixed.reset();resetting=false;
  const t=fixed.stamp(event);
  ok(Number.isInteger(t)&&t<=now()&&now()-t<=1,`fresh sample accepted skew=${skew} frac=${frac} got ${t}`);
  eq(fixed.stamp(event),null,'duplicate rejected');
  resetting=true;
  const legacy=legacyClock({now,origin:()=>origin});legacy.reset();resetting=false;
  const lt=legacy.stamp(event);
  // The legacy clock drops a fresh sample whenever skew pushes it past n+1.
  if(skew+frac-.05>=1)eq(lt,null,`legacy defect reproduced skew=${skew} frac=${frac}`);
 }
}

// Freshness, future, reset and ordering gates are preserved.
{
 let wall=1800000000000,perf=5000;
 const c=createEventClock({now:()=>wall,monotonic:()=>perf});c.reset();
 wall+=100;perf+=100;
 eq(c.stamp({timeStamp:perf-10}),wall-10,'10 ms old sample keeps its age');
 eq(c.stamp({timeStamp:perf-20}),null,'older than last rejected');
 eq(c.stamp({timeStamp:perf+5}),null,'future in own domain rejected');
 wall+=5000;perf+=5000;
 eq(c.stamp({timeStamp:perf-3001}),null,'stale > 3000 ms rejected');
 eq(c.stamp({timeStamp:perf-3000}),wall-3000,'exact 3000 ms boundary accepted');
 c.reset();
 eq(c.stamp({timeStamp:perf-1}),null,'sample from before reset rejected');
 eq(c.stamp({timeStamp:perf}),wall,'sample at reset accepted');
 eq(c.stamp({timeStamp:-1}),null,'negative stamp rejected');
 eq(c.stamp({timeStamp:NaN}),null,'non-finite stamp rejected');
 eq(c.stamp({}),null,'missing stamp rejected');
 wall+=17;perf+=17;
 eq(c.stamp({timeStamp:wall+.75}),wall,'legacy epoch stamp within rounding accepted');
 eq(c.stamp({timeStamp:wall+5}),null,'legacy epoch future stamp rejected');
}

// Long-lived page: monotonic and wall clocks drift seconds apart (NTP slew).
// V9.214 would reject every sample forever; V9.219 keeps working.
{
 const wall=1800000000000,origin=1790000000000,drift=4000;
 const perf=wall-origin+drift;
 let w=wall-100;const fixed=createEventClock({now:()=>w,monotonic:()=>perf});fixed.reset();w=wall;
 eq(fixed.stamp({timeStamp:perf-2}),wall-2,'drifted page still accepts fresh samples');
 const legacy=legacyClock({now:()=>wall,origin:()=>origin});legacy.reset();
 eq(legacy.stamp({timeStamp:perf-2}),null,'legacy rejects all samples after drift');
}
console.log(checks,'V9.219 event-clock assertions PASS');
