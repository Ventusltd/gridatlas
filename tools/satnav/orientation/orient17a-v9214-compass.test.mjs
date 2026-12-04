import assert from 'node:assert/strict';
import {createEventClock} from './orient17a-v9214-event-clock.mjs';
import {createHeadingFilter} from './orient17a-heading-filter.mjs';
let now=1800000000000,base=now-500,checks=0;
const c=createEventClock({now:()=>now,origin:()=>base});c.reset();
for(let i=0;i<1000;i++){
 now+=17;
 for(const f of [0,.125,.5,.875]){
  c.reset();assert.equal(c.stamp({timeStamp:now-base+f}),now);checks++;
  assert.equal(c.stamp({timeStamp:now-base+f}),null);checks++;
  assert.equal(c.stamp({timeStamp:now-base+1}),null);checks++;
  assert.equal(c.stamp({timeStamp:now-base-3001}),null);checks++;
 }
}
c.reset();assert.equal(c.stamp({timeStamp:now+.75}),now);checks++;
now-=10;assert.equal(c.stamp({timeStamp:now}),null);checks++;
c.reset();assert.equal(c.stamp({timeStamp:now}),now);checks++;
console.log(checks,'clock assertions PASS');
const obs=(degrees,timestampMs)=>({degrees,timestampMs,accuracyDeg:5,frame:0,provenance:'p'});
const f=createHeadingFilter();f.push(obs(0,1000));assert.equal(f.push(obs(180,1017)),null);assert.equal(f.push(obs(180,1034)),null);assert.equal(f.push(obs(180,1266)),null);let r=f.push(obs(180,1267));assert.equal(r.degrees,180);assert.ok(r.accuracyDeg>100);r=f.push(obs(180,2267));assert.ok(r.accuracyDeg<25);f.reset();f.push(obs(359,3000));assert.ok(f.push(obs(1,3017)).degrees>=359);console.log('heading persistence and inflation PASS');
