import test from 'node:test';
import assert from 'node:assert/strict';
import {createArrival} from './orient17a-v9212-navigation.mjs';
import {eligibleObservation,createReference} from './orient17a-v9212-heading.mjs';
const t=Date.UTC(2026,11,4),fix={latitude:0,longitude:120,accuracyM:3,timestampMs:t};
test('arrival across all allowed cadences, no duplicate or gap bypass',()=>{
 for(const gap of [1000,2000,2250,2251,2300,2500,2501]){
  const a=createArrival(),seen=[];for(let i=0;i<3;i++){const now=t+i*gap;seen.push(a.observe({fix:{...fix,timestampMs:now},metrics:{distanceM:2},key:'x',now}));}
  assert.deepEqual(seen,[false,false,gap<=2500],String(gap));
 }
 const a=createArrival();for(let i=0;i<=20;i++){const now=t+i*100;assert.equal(a.observe({fix:{...fix,timestampMs:now},metrics:{distanceM:2},key:'x',now}),i===20);}
 const b=createArrival();for(let i=0;i<10;i++)assert.equal(b.observe({fix,metrics:{distanceM:2},key:'x',now:t}),false);
});
test('zero heading accuracy rejected and altitude quality explicit',()=>{
 const event={beta:0,gamma:0,webkitCompassHeading:0,webkitCompassAccuracy:0};assert.equal(eligibleObservation(event,0,t),null);
 const obs=eligibleObservation({...event,webkitCompassAccuracy:3},0,t);assert.ok(obs);
 const r=createReference();for(const acc of [null,0,501,NaN])assert.equal(r.resolve(obs,{...fix,altitudeM:100,altitudeAccuracyM:acc},t).source.altitudeAssumed,true);
 assert.equal(r.resolve(obs,{...fix,altitudeM:100,altitudeAccuracyM:10},t).source.altitudeAssumed,false);
 assert.equal(r.resolve(obs,{...fix,altitudeM:NaN},t),null);
});
