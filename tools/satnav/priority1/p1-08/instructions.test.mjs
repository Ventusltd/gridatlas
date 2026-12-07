import assert from 'node:assert/strict';
import {describeWalk} from './instructions.mjs';
let checks=0;
const check=(actual,expected)=>{assert.deepEqual(actual,expected);checks++};
const s=(a,b=a,kind='road',lengthMm=10000)=>({startBearing:a,endBearing:b,kind,lengthMm});
const route=(a,b,j='junction')=>describeWalk({segments:[a,b],junctions:[j]});
check(route(s(0),s(90)).maneuvers[1].instruction,'Turn right');
check(route(s(0),s(270)).maneuvers[1].instruction,'Turn left');
check(route(s(350),s(10)).maneuvers[1].instruction,'Continue straight');
check(route(s(10),s(350)).maneuvers[1].instruction,'Continue straight');
check(route(s(0),s(25)).maneuvers[1].instruction,'Continue straight');
check(route(s(0),s(26)).maneuvers[1].instruction,'Turn right');
check(route(s(0),s(334)).maneuvers[1].instruction,'Turn left');
check(route(s(0),s(0,0,'footpath')).maneuvers[1].instruction,'Follow the footpath');
check(route(s(0),s(90),'bend').maneuvers.length,2);
check(route(s(0),s(90),'unknown').reason,'unverified-junction');
check(route(s(0),s(0,0,'footpath'),'bend').reason,'unverified-path-transition');
check(route(s(0),s(180)).reason,'unsupported-reversal');
check(route(s(0),s(150)).reason,'unsupported-reversal');
check(route(s(0),s(210)).reason,'unsupported-reversal');
check(route(s(0),s(149)).maneuvers[1].instruction,'Turn right');
check(route(s(0),s(211)).maneuvers[1].instruction,'Turn left');
check(route(s(0),s(360)).reason,'invalid-segment');
check(route(s(0),s(NaN)).reason,'invalid-segment');
check(route(s(0),s(0,0,'road',0)).reason,'invalid-segment');
check(route(s(0),s(0,0,'road',1.1)).reason,'invalid-segment');
check(route(s(0),s(0,0,'unknown')).reason,'invalid-segment');
check(route(s(0,0,'road',Number.MAX_SAFE_INTEGER),s(0)).reason,'distance-overflow');
check(describeWalk().reason,'incomplete-route');
for(const input of [null, false, 0, '', [], {}])
  check(describeWalk(input),{status:'unavailable',reason:'incomplete-route',maneuvers:[]});
check(describeWalk({segments:[s(0)],junctions:['junction']}).reason,'incomplete-route');
const single=describeWalk({segments:[s(0,0,'footpath',123)],junctions:[]});
check(single.maneuvers[0].instruction,'Follow the footpath');
check(single.maneuvers[1].instruction,'Destination approach ahead');
check(single.totalMm,123);
check(single.maneuvers.map(m=>m.distanceToNextMm),[123,null]);
check(single.maneuvers.map(m=>m.remainingMm),[123,0]);
const multi=describeWalk({segments:[s(0,0,'road',11),s(90,90,'road',22),s(90,90,'road',33)],junctions:['junction','bend']});
check(multi.maneuvers.map(m=>m.index),[0,1,3]);
check(multi.maneuvers.map(m=>m.distanceFromStartMm),[0,11,66]);
check(multi.maneuvers.map(m=>m.distanceToNextMm),[11,55,null]);
check(multi.maneuvers.map(m=>m.remainingMm),[66,55,0]);
for(let h=0;h<360;h++){
  for(const [d,label] of [[0,'Continue straight'],[25,'Continue straight'],[26,'Turn right'],[90,'Turn right'],[-26,'Turn left'],[-90,'Turn left']]){
    check(route(s(h),s((h+d+360)%360)).maneuvers[1].instruction,label);
  }
}
console.log('P1-08: '+checks+' checks passed (synthetic only)');
