// SPDX-License-Identifier: Apache-2.0
// V9.221: direct walk / ordered guidance survive a backward wall-clock step;
// pre-suspension fixes still cannot establish arrival. Reproduces the R03 freeze.
import assert from 'node:assert/strict';
import {createDirectWalk as r03} from './kuiper-r03-direct.mjs';
import {createDirectWalk} from './kuiper-v9221-direct.mjs';
import {createWaypointGuidance} from '../guidance/kuiper-v9221-ordered.mjs';
import {createWallDomain} from '../gps/kuiper-v9221-wall-domain.mjs';
import * as maths from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import * as compass from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs';
let n=0;const eq=(a,b,m)=>{assert.equal(a,b,m);n++;};
const HOUR=3600000;
function clocks(){const c={mono:1000,wall:1700000000000};c.domain=()=>createWallDomain({wall:()=>c.wall,monotonic:()=>c.mono});c.tick=ms=>{c.mono+=ms;c.wall+=ms;};return c;}
const fix=(ts,lat=0,acc=3)=>({longitude:0,latitude:lat,accuracyM:acc,timestampMs:ts});
// wall-domain unit
{const c=clocks(),d=c.domain();eq(d.shift(),0,'baseline');c.tick(1000);eq(d.shift(),0,'no step');
 c.wall+=-400;eq(d.shift(),0,'400 ms drift ignored');c.wall-=HOUR;eq(d.shift(),-HOUR,'backward hour detected');eq(d.shift(),0,'reported once');
 c.wall+=HOUR*2;eq(d.shift(),0,'forward step needs no correction');}
// single target
for(const [name,make,expectRecover] of [['R03',c=>r03(maths,compass),false],['V9.221',c=>createDirectWalk(maths,compass,{wallDomain:c.domain()}),true]]){
 const c=clocks(),w=make(c);
 w.setTargets([{id:'t',coordinate:[0,0.001]}],c.wall);
 c.tick(1000);eq(w.locate(fix(c.wall),c.wall).status,'guiding',name+' guiding before step');
 c.tick(1000);c.wall-=HOUR;
 eq(w.locate(fix(c.wall),c.wall).status==='guiding',expectRecover,name+(expectRecover?' recovers':' freezes (defect reproduced)')+' after backward wall step');
}
// suspension evidence survives the step
{
 const c=clocks(),w=createDirectWalk(maths,compass,{wallDomain:c.domain()});
 w.setTargets([{id:'t',coordinate:[0,0.00001]}],c.wall);
 c.tick(1000);const pre=c.wall-500;w.locate(fix(c.wall),c.wall);
 c.tick(100);w.suspend(c.wall);
 c.tick(1000);c.wall-=HOUR;
 eq(w.locate(fix(pre-HOUR),c.wall).status,'waiting','pre-suspension fix (re-expressed) still rejected after step');
 let s;for(let i=0;i<3;i++){c.tick(1000);s=w.locate(fix(c.wall),c.wall).status;}
 eq(s,'complete','fresh post-step fixes arrive conservatively (3 fixes over 2 s)');
}
// ordered multi-waypoint guidance keeps progress across the step
{
 const c=clocks(),g=createWaypointGuidance(maths,compass,{wallDomain:c.domain()});
 g.setRoute([{id:'a',coordinate:[0,0]},{id:'b',coordinate:[0,0.002]},{id:'c',coordinate:[0,0.004]}],c.wall);
 let r;for(let i=0;i<3;i++){c.tick(1000);r=g.locate(fix(c.wall,0),c.wall);}
 const before=r.targetIndex;eq(before>=1,true,'progress made before step (target '+before+')');
 c.tick(1000);c.wall-=HOUR;r=g.locate(fix(c.wall,0.0001),c.wall);
 eq(r.status!=='waiting',true,'ordered guidance not frozen after step ('+r.status+')');
 eq(r.targetIndex,before,'completed portion preserved across step');
}
console.log(n,'V9.221 wall-step walk assertions PASS');
