// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import {relativeGuidance} from './orient17a-v9212-navigation.mjs';
import {checkedGuidance} from './kuiper-r01-checked-guidance.mjs';

const now=1796356860000;
const m={bearingDeg:0,accuracyM:3,distanceM:100};
const head={reference:'true',degrees:0,accuracyDeg:3,timestampMs:now};
const cases=[
 ['valid',m,head,now,true],
 ['stale at +3001ms',m,head,now+3001,false],
 ['exact +3000ms',m,head,now+3000,true],
 ['future observation',m,head,now-1,false],
 ['NaN clock',m,head,NaN,false],
 ['negative infinite clock',m,head,-Infinity,false],
 ['positive infinite clock',m,head,Infinity,false],
 ['string clock',m,head,String(now),false],
 ['null clock',m,{...head,timestampMs:0},null,false],
 ['negative accuracy',{...m,accuracyM:-1},head,now,false],
 ['zero accuracy',{...m,accuracyM:0},head,now,false],
 ['accuracy above 30m',{...m,accuracyM:31},head,now,false],
 ['negative bearing',{...m,bearingDeg:-1000},head,now,false],
 ['bearing 360',{...m,bearingDeg:360},head,now,false],
 ['negative distance',{...m,distanceM:-2,accuracyM:-3},head,now,false],
 ['NaN distance',{...m,distanceM:NaN},head,now,false],
 ['inside uncertainty',{...m,distanceM:2},head,now,false],
 ['magnetic heading',m,{...head,reference:'magnetic'},now,false],
 ['disturbed heading',m,{...head,disturbed:true},now,false],
 ['west',{...m,bearingDeg:270},head,now,true]
];
for(const [name,metrics,heading,clock,expected] of cases){
 test(name,()=>{
  const result=checkedGuidance(metrics,heading,clock);
  assert.equal(Number.isFinite(result.relativeDeg),expected);
  if(expected)assert.deepEqual(result,relativeGuidance(metrics,heading,clock));
  else {
   assert.equal(result.relativeDeg,null);
   assert.equal(result.label,'Direction uncertain');
  }
 });
}
