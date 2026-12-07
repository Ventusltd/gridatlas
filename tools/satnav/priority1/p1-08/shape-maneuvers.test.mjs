import assert from 'node:assert/strict';
import {describeWalk} from './instructions.mjs';
import {toShapeManeuvers} from './shape-maneuvers.mjs';
let checks=0;
const check=(a,b)=>{assert.deepEqual(a,b);checks++};
const segment=(bearing)=>({startBearing:bearing,endBearing:bearing,kind:'road',lengthMm:10000});
const plan=describeWalk({segments:[segment(0),segment(90),segment(90)],junctions:['junction','bend']});
const bad={status:'unavailable',maneuvers:[]};
check(toShapeManeuvers(plan,[0,2,5,8],9),{status:'candidate',maneuvers:[{index:0,instruction:'Continue straight'},{index:2,instruction:'Turn right'},{index:8,instruction:'Destination approach ahead'}]});
for(const mapping of [null,[],[0,2,8],[0,2,2,8],[0,5,2,8],[0,2.5,5,8],[1,2,5,8],[0,2,5,9],[0,2,5,7],[0,2,,8]])check(toShapeManeuvers(plan,mapping,9),bad);
for(const count of [null,1,9.5,Infinity,8,10])check(toShapeManeuvers(plan,[0,2,5,8],count),bad);
for(const p of [null,{status:'unavailable',maneuvers:[]},{status:'candidate',maneuvers:[]},{status:'candidate',maneuvers:[null,{index:3,instruction:'End'}]},{status:'candidate',maneuvers:[{index:0,instruction:'Start'},{index:0,instruction:'Duplicate'},{index:3,instruction:'End'}]},{status:'candidate',maneuvers:[{index:0,instruction:'Start'},{index:2,instruction:''},{index:3,instruction:'End'}]}])check(toShapeManeuvers(p,[0,2,5,8],9),bad);
for(let a=1;a<=8;a++)for(let b=1;b<=8;b++)for(let c=1;c<=8;c++){
 const bounds=[0,a,a+b,a+b+c];
 check(toShapeManeuvers(plan,bounds,a+b+c+1).maneuvers.map(m=>m.index),[0,a,a+b+c]);
}
console.log('P1-08 shape adapter: '+checks+' checks passed (synthetic only)');
