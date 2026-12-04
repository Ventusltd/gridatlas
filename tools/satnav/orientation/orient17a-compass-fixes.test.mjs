import test from 'node:test';
import assert from 'node:assert/strict';
import {createEventClock} from './orient17a-event-clock.mjs';
import {createHeadingFilter} from './orient17a-heading-filter.mjs';
const obs=(degrees,timestampMs)=>({degrees,timestampMs,accuracyDeg:5,frame:0,provenance:'p'});
test('same-ms event accepted (t not > now)',()=>{
 const c=createEventClock({now:()=>1000});
 const t=c.stamp({timeStamp:5.7});
 assert.ok(!(t>1000));
});
test('monotonic under NTP step back, never in future',()=>{
 let n=5000;const c=createEventClock({now:()=>n});
 const a=c.stamp({}),b=c.stamp({});n=4000;const d=c.stamp({});
 assert.ok(b>a);assert.ok(d>b);
 assert.ok(Math.abs(d-(b+0.001))<1e-9);
 n=9000;assert.equal(c.stamp({}),9000);
});
test('transient 359.2 -> 150,151 at 16.7ms does not snap',()=>{
 const f=createHeadingFilter();let t=1000;
 for(let i=0;i<5;i++){f.push(obs(359.2,t));t+=16.7;}
 assert.equal(f.push(obs(150,t)),null);t+=16.7;
 assert.equal(f.push(obs(151,t)),null);t+=16.7;
 const r=f.push(obs(359.2,t));
 assert.ok(r&&Math.abs(((r.degrees-359.2+540)%360)-180)<1);
});
test('reversal held 400ms snaps with inflated accuracy',()=>{
 const f=createHeadingFilter();let t=1000;
 f.push(obs(0,t));
 let r;for(let i=0;i<=24;i++){t+=16.7;r=f.push(obs(180,t));}
 assert.ok(r&&r.degrees===180);
 assert.ok(r.accuracyDeg>100);
 let later;for(let i=0;i<60;i++){t+=16.7;later=f.push(obs(180,t));}
 assert.ok(later.accuracyDeg<r.accuracyDeg);
});
test('359->1 wrap smooth',()=>{
 const f=createHeadingFilter();f.push(obs(359,1000));
 const r=f.push(obs(1,1016.7));
 assert.ok(r.degrees>=359||r.degrees<=1.01);
});
