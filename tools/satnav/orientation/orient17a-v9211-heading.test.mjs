import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleObservation,createReference,createHeadingFilter} from './orient17a-v9211-heading.mjs';
const now=Date.UTC(2026,11,4),fix={latitude:0,longitude:120,accuracyM:3,timestampMs:now};
const obs=(degrees,t=now)=>({reference:'magnetic',provenance:'webkit-magnetic',frame:0,degrees,accuracyDeg:3,timestampMs:t});
test('reference and altitude gates',()=>{
 const r=createReference();assert.ok(r.resolve(obs(0),fix,now));assert.equal(r.resolve(obs(0),fix,now).source.altitudeAssumed,true);
 for(const f of [{...fix,altitudeM:851000},{...fix,altitudeM:NaN},{...fix,longitude:181},{...fix,accuracyM:31},{...fix,timestampMs:now-10001}])assert.equal(r.resolve(obs(0),f,now),null);
 assert.equal(r.resolve({...obs(0),reference:'true'},fix,now),null);
 assert.equal(r.resolve(obs(0,now-3001),fix,now),null);
});
test('pose and circular reversal',()=>{
 const e={beta:0,gamma:0,webkitCompassHeading:0,webkitCompassAccuracy:3};
 assert.ok(eligibleObservation(e,0,now));assert.equal(eligibleObservation({...e,beta:100},0,now),null);assert.equal(eligibleObservation({...e,beta:null},0,now),null);
 const s=createHeadingFilter();assert.equal(s.push(obs(359)).degrees,359);assert.ok(s.push(obs(1,now+100)).degrees>359);assert.equal(s.push(obs(180,now+200)),null);assert.equal(s.push(obs(180,now+200)),null);assert.equal(s.push(obs(180,now+300)).degrees,180);
});
