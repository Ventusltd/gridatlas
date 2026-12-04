// SPDX-License-Identifier: Apache-2.0
// V9.221 time contract, KUIPER-R01 boundary and relative-direction regression.
// Simulated clocks only; no device evidence.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createEventClock as clock9219} from './orient17a-v9219-event-clock.mjs';
import {createEventClock,toWall} from './orient17a-v9221-event-clock.mjs';
import {relativeGuidance,geometry,createArrival} from './orient17a-v9221-navigation.mjs';
import * as v9212 from './orient17a-v9212-navigation.mjs';
import {createReference} from './orient17a-v9221-heading.mjs';
import {createHeadingFilter} from './orient17a-heading-filter.mjs';
import {createFixOrder} from '../gps/kuiper-v9221-fix-order.mjs';
let n=0;const ok=(v,m)=>{assert.ok(v,m);n++;},eq=(a,b,m)=>{assert.equal(a,b,m);n++;};
const section=s=>console.log('--',s);

section('A. compass event clock: monotonic domain');
{
 let mono=1000,wall=1800000000000;
 const opts={monotonic:()=>mono,wall:()=>wall};
 const c=createEventClock(opts);c.reset();mono+=100;wall+=100;
 eq(c.stamp({timeStamp:mono-5}),mono-5,'fresh sample keeps monotonic time');
 eq(c.stamp({timeStamp:mono-5}),null,'repeated timestamp rejected');
 eq(c.stamp({timeStamp:mono-6}),null,'out-of-order sample rejected');
 eq(c.stamp({timeStamp:mono+2}),null,'future sample (own domain) rejected');
 eq(c.stamp({timeStamp:mono+.5}),mono,'sub-ms rounding clamps to now');
 // Wall clock steps back one hour: V9.221 is unaffected.
 wall-=3600000;mono+=50;
 eq(c.stamp({timeStamp:mono-1}),mono-1,'backward wall step: next sample accepted');
 wall+=7200000;mono+=50;
 eq(c.stamp({timeStamp:mono-1}),mono-1,'forward wall step: next sample accepted');
 mono+=4000;
 eq(c.stamp({timeStamp:mono-3001}),null,'older than 3000 ms rejected');
 eq(c.stamp({timeStamp:mono-3000}),mono-3000,'exact 3000 ms accepted');
 eq(c.stamp({timeStamp:-1}),null,'negative stamp rejected');
 eq(c.stamp({timeStamp:NaN}),null,'NaN stamp rejected');
 c.reset();mono+=10;
 eq(c.stamp({timeStamp:mono-20}),null,'sample from before reset (permission/frame change) rejected');
 eq(c.stamp({timeStamp:wall-2}),mono-2,'legacy epoch stamp re-expressed as monotonic');
 eq(c.stamp({timeStamp:wall+5000}),null,'legacy epoch future stamp rejected');
 const w=toWall(mono-250,opts);
 eq(w.ageMs,250,'toWall keeps monotonic age');eq(w.wallMs,wall-250,'toWall expresses sample in current wall');
 eq(toWall(mono+5,opts),null,'toWall rejects future');
}
section('A2. reproduction: V9.219 freezes after a backward wall step');
{
 let mono=1000,wall=1800000000000;
 const old=clock9219({now:()=>wall,monotonic:()=>mono});old.reset();
 mono+=100;wall+=100;
 ok(old.stamp({timeStamp:mono-1})!==null,'V9.219 accepts before the step');
 wall-=3600000;mono+=100;
 eq(old.stamp({timeStamp:mono-1}),null,'V9.219 rejects every sample after a backward wall step (defect reproduced)');
 const fixed=createEventClock({monotonic:()=>mono,wall:()=>wall});fixed.reset();mono+=1;
 ok(fixed.stamp({timeStamp:mono})!==null,'V9.221 accepts');
}
section('B. GPS ordering watermark (epoch domain, monotonic step detection)');
{
 let mono=5000,wall=1800000000000;
 const o=createFixOrder({wall:()=>wall,monotonic:()=>mono});
 ok(o.admit(wall-100),'first fix admitted');o.commit(wall-100);
 ok(!o.admit(wall-100),'duplicate fix rejected');
 ok(!o.admit(wall-200),'older delayed callback rejected');
 ok(!o.admit(wall-11000),'stale fix cannot overwrite newer');
 mono+=1000;wall+=1000;
 ok(o.admit(wall-10),'newer fix admitted');o.commit(wall-10);
 // Backward wall step of one hour.
 mono+=1000;wall+=1000-3600000;
 ok(!o.admit(wall-20000),'after step: stale fix in the new domain still rejected');
 ok(o.admit(wall-10),'after step: fresh fix clears the watermark');o.commit(wall-10);
 ok(!o.admit(wall-20),'after step: ordering re-established');
 // Forward step and device sleep (monotonic pause) never reset.
 const before=o.last();wall+=7200000;
 ok(!o.admit(before),'forward step: an old timestamp is still rejected');
 ok(o.admit(wall-5),'forward step: new fix admitted normally');o.commit(wall-5);
 wall+=600000; // monotonic paused during sleep: offset grows
 ok(!o.admit(wall-600010),'sleep: pre-sleep timestamp rejected');
 ok(o.admit(NaN),'non-finite left to the canonical field-state gate (R02 behaviour)');
 o.reset();ok(o.admit(1),'reset clears watermark');
 // Small skew is not a step.
 const p=createFixOrder({wall:()=>wall,monotonic:()=>mono});p.commit(wall-1);mono+=10;wall+=10-500;
 ok(!p.admit(wall-1-0),'500 ms backward drift is not treated as a discontinuity');
}
section('C. KUIPER-R01 guards now inside the canonical relativeGuidance');
{
 const now=1796356860000,m={bearingDeg:0,accuracyM:3,distanceM:100};
 const head={reference:'true',degrees:0,accuracyDeg:3,timestampMs:now};
 const cases=[['valid',m,head,now,true],['stale at +3001ms',m,head,now+3001,false],['exact +3000ms',m,head,now+3000,true],
  ['future observation',m,head,now-1,false],['NaN clock',m,head,NaN,false],['-Infinity clock',m,head,-Infinity,false],
  ['+Infinity clock',m,head,Infinity,false],['string clock',m,head,String(now),false],['null clock',m,{...head,timestampMs:0},null,false],
  ['negative accuracy',{...m,accuracyM:-1},head,now,false],['zero accuracy',{...m,accuracyM:0},head,now,false],
  ['accuracy above 30m',{...m,accuracyM:31},head,now,false],['negative bearing',{...m,bearingDeg:-1000},head,now,false],
  ['bearing 360',{...m,bearingDeg:360},head,now,false],['negative distance',{...m,distanceM:-2,accuracyM:-3},head,now,false],
  ['NaN distance',{...m,distanceM:NaN},head,now,false],['inside uncertainty',{...m,distanceM:2},head,now,false],
  ['magnetic heading',m,{...head,reference:'magnetic'},now,false],['disturbed heading',m,{...head,disturbed:true},now,false],
  ['west',{...m,bearingDeg:270},head,now,true]];
 let baselineWrong=0;
 for(const [name,metrics,heading,clock,expected] of cases){
  const r=relativeGuidance(metrics,heading,clock);
  eq(Number.isFinite(r.relativeDeg),expected,'R01 '+name);
  if(expected)assert.deepEqual(r,v9212.relativeGuidance(metrics,heading,clock));
  else{eq(r.label,'Direction uncertain','label '+name);}
  if(Number.isFinite(v9212.relativeGuidance(metrics,heading,clock).relativeDeg)!==expected)baselineWrong++;
 }
 eq(baselineWrong,8,'V9.212 baseline mis-handles 8 of 20 R01 fixtures (12/20), V9.221 20/20');
 eq(relativeGuidance({distanceM:500,reason:'GPS uncertain'},null,now).distanceM,500,'distance retained when direction withheld');
 const ref=createReference();
 const o={reference:'magnetic',provenance:'webkit-magnetic',degrees:10,accuracyDeg:3,timestampMs:now-10};
 const f={latitude:51.5,longitude:-.12,accuracyM:3,timestampMs:now-10};
 eq(ref.resolve(o,f,NaN),null,'createReference rejects NaN clock');
 eq(ref.resolve(o,f,String(now)),null,'createReference rejects string clock');
 ok(ref.resolve(o,f,now)?.reference==='true','createReference resolves with a valid clock');
}
section('D. relative direction = target bearing − true heading, in [-180,180)');
{
 const now=1796356860000;
 const norm=x=>((x%360)+540)%360-180;
 let worst=0;
 for(let b=0;b<360;b+=7.5)for(let h=0;h<360;h+=1){
  const r=relativeGuidance({bearingDeg:b,accuracyM:3,distanceM:1000},{reference:'true',degrees:h,accuracyDeg:2,timestampMs:now},now).relativeDeg;
  worst=Math.max(worst,Math.abs(r-norm(b-h)));ok(r>=-180&&r<180,'interval');
 }
 ok(worst<1e-9,'48x360 grid matches formula');
 const g=h=>relativeGuidance({bearingDeg:0,accuracyM:3,distanceM:1000},{reference:'true',degrees:h,accuracyDeg:2,timestampMs:now},now).relativeDeg;
 ok(Math.abs(g(359)-1)<1e-9&&Math.abs(g(0))<1e-9&&Math.abs(g(1)+1)<1e-9,'359 -> 0 -> 1 crossing is continuous (+1, 0, -1)');
 // Filter: stationary 360-degree rotation through north, then a rapid 180 reversal.
 const filter=createHeadingFilter();let t=0,h=350,out;
 const push=d=>filter.push({reference:'magnetic',provenance:'webkit-magnetic',frame:0,degrees:d,accuracyDeg:3,timestampMs:t+=100});
 for(let i=0;i<48;i++){out=push(h=(h+7.5)%360);ok(out&&Number.isFinite(out.degrees),'rotation sample '+i);}
 ok(Math.abs(norm(out.degrees-h))<=25,'filter lag while turning at 75 deg/s stays under 25 deg ('+norm(out.degrees-h).toFixed(1)+')');
 for(let i=0;i<10;i++)out=push(h);
 ok(Math.abs(norm(out.degrees-h))<1,'filter settles within 1 deg after 1 s stationary');
 const first=push((h+180)%360);eq(first,null,'single 180 jump withheld (no confident direction)');
 eq(push((h+180)%360),null,'reversal unconfirmed at 100 ms');eq(push((h+180)%360),null,'reversal unconfirmed at 200 ms');
 const confirmed=push((h+180)%360);
 ok(confirmed&&Math.abs(norm(confirmed.degrees-(h+180)))<1e-9&&confirmed.accuracyDeg>=180,'reversal confirmed once persistent >= 250 ms, with 180 deg accuracy inflation');
 const nowT=1796356860000;const rel=o=>relativeGuidance({bearingDeg:0,accuracyM:3,distanceM:1000},{reference:'true',degrees:o.degrees,accuracyDeg:o.accuracyDeg,timestampMs:nowT},nowT).relativeDeg;
 eq(rel(confirmed),null,'no confident arrow immediately after the reversal');
 let k=0,o2;do{o2=push((h+180)%360);k++;}while(!Number.isFinite(rel(o2))&&k<20);
 ok(k<=10,'arrow confidence returns within 1 s of a confirmed reversal (took '+k*100+' ms)');
}
section('E. GPS geometry and arrival time gates (epoch domain, unchanged limits)');
{
 const now=1800000000000,target=[-.12,51.501];
 const fix=ts=>({longitude:-.12,latitude:51.5,accuracyM:3,timestampMs:ts});
 ok(Number.isFinite(geometry(fix(now-10000),target,now).bearingDeg),'10 s GPS boundary accepted');
 eq(geometry(fix(now-10001),target,now).bearingDeg,null,'10.001 s GPS rejected');
 eq(geometry(fix(now+1),target,now).bearingDeg,null,'future GPS rejected');
 const a=createArrival();const near={distanceM:5};
 eq(a.observe({fix:fix(now),metrics:near,key:'k',now}),false,'one fix is not arrival');
 eq(a.observe({fix:fix(now),metrics:near,key:'k',now}),false,'re-rendering the same fix adds no evidence');
 eq(a.observe({fix:fix(now+1000),metrics:near,key:'k',now:now+1000}),false,'two fixes not arrival');
 eq(a.observe({fix:fix(now+2000),metrics:near,key:'k',now:now+2000}),true,'three fixes over 2 s arrive');
 eq(a.observe({fix:fix(now+3000),metrics:near,key:'other',now:now+3000}),false,'changing target discards evidence');
 eq(a.observe({fix:{...fix(now+4000),accuracyM:20},metrics:near,key:'other',now:now+4000}),false,'poor accuracy cannot arrive');
}
section('F. R02 callback: successor body, existing cases plus wall-step recovery');
{
 const read=p=>readFileSync(new URL('../../../'+p,import.meta.url),'utf8');
 const source=read('atlas/modules/202612041230-kuiper-r02-camera.js');
 const field=read('tools/satnav/field-reliability/state.mjs');
 const compass=read('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs');
 const body=source.split('watch = navigator.geolocation.watchPosition(position => {')[1].split('      }, error => {')[0];
 ok(body.includes('fixOrder.admit(next.timestampMs)')&&body.includes('fixOrder.commit(next.timestampMs)'),'successor body uses the watermark module');
 const quality=new Function('Date',compass.slice(compass.indexOf('export const MAX_AGE_MS'),compass.indexOf('export function guide')).replaceAll('export ','')+';return fixQuality;');
 const assess=new Function(field.replace('export function','function')+';return assessFieldState;')();
 const callback=new Function('s','position','assess','canonicalQuality','fixOrder',`
   const {active,generation}=s;let lastFixMs=s.lastFixMs,notice=s.notice;
   const fieldState=fix=>assess({tracking:true,hidden:false,resumedAt:null,fix,now:s.now(),permissionDenied:false},canonicalQuality);
   const setFix=fix=>{s.fix=fix;s.writes++};const centreOnFix=()=>{};const render=()=>{s.lastFixMs=lastFixMs;s.notice=notice};
   ${body}`);
 let mono=5000,wall=1800000000000;
 const FakeDate={now:()=>wall};
 const q=quality(FakeDate);
 const s={active:1,generation:1,lastFixMs:-Infinity,notice:'',fix:null,writes:0,now:()=>wall};
 const order=createFixOrder({wall:()=>wall,monotonic:()=>mono});
 const emit=ts=>callback(s,{timestamp:ts,coords:{longitude:-.12,latitude:51.5,accuracy:3}},assess,q,order);
 emit(wall-10);ok(s.fix?.timestampMs===wall-10,'fix accepted');
 mono+=1000;wall+=1000;emit(wall-10);const pre=s.fix.timestampMs;
 mono+=1000;wall+=1000-3600000; // backward step
 emit(wall-10);ok(s.fix.timestampMs===wall-10&&s.fix.timestampMs<pre,'GPS recovers immediately after a backward wall step');
 emit(wall-30);ok(s.fix.timestampMs===wall-10,'stale delayed callback cannot overwrite newer');
 // Without the module (V9.220 guard) the same step freezes GPS.
 let last=pre;const frozen=ts=>ts<=last;ok(frozen(wall-10),'V9.220 guard would reject the post-step fix (defect reproduced)');
}
console.log(n,'V9.221 time-contract / R01 / direction assertions PASS');
