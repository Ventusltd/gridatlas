// R02: exercise the exact callback body with pinned canonical quality functions.
// This is a callback-level test, not full application/browser acceptance.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
function runCases(source,field,compass){
 const begin='watch = navigator.geolocation.watchPosition(position => {';
 const end='      }, error => {';
 const body=source.split(begin)[1].split(end)[0];
 const quality=new Function(compass.slice(compass.indexOf('export const MAX_AGE_MS'),compass.indexOf('export function guide')).replaceAll('export ','')+';return fixQuality;')();
 const assess=new Function(field.replace('export function','function')+';return assessFieldState;')();
 const callback=new Function('s','position','assess','canonicalQuality',`
   const {active,generation}=s;
   let lastFixMs=s.lastFixMs, notice=s.notice;
   const fieldState=fix=>assess({tracking:s.tracking,hidden:s.hidden,resumedAt:s.resumedAt,fix,now:s.now,permissionDenied:s.denied},canonicalQuality);
   const setFix=fix=>{s.fix=fix;s.writes++};
   const centreOnFix=()=>{s.centres++};
   const render=()=>{s.lastFixMs=lastFixMs;s.notice=notice;s.renders++};
   ${body}
 `);
 const at=100000;
 const position=(timestamp,accuracy=3,longitude=-.12)=>({timestamp,coords:{longitude,latitude:51.5,accuracy}});
 const state=()=>({active:1,generation:1,lastFixMs:-Infinity,notice:'',fix:null,writes:0,centres:0,renders:0,tracking:true,hidden:false,resumedAt:null,denied:false,now:at});
 const emit=(s,...args)=>callback(s,position(...args),assess,quality);
 const tests=[
 ['older stale sample preserves newer fix',()=>{const s=state();emit(s,at-10);const before=s.fix;emit(s,at-11000);return s.fix===before&&s.writes===1}],
 ['older invalid coordinates cannot erase valid fix',()=>{const s=state();emit(s,at-10);const before=s.fix;emit(s,at-20,3,181);return s.fix===before&&s.writes===1}],
 ['duplicate poor reading ignored',()=>{const s=state();emit(s,at-10);const before=s.fix;emit(s,at-10,75);return s.fix===before&&s.writes===1}],
 ['new poor reading remains measured',()=>{const s=state();emit(s,at-10);emit(s,at-5,75);return s.fix.accuracyM===75&&s.notice==='Low GPS accuracy'}],
 ['new valid reading recovers',()=>{const s=state();emit(s,at-10,75);emit(s,at-5);return s.fix.accuracyM===3&&s.notice===''}],
 ['initial stale reading rejected',()=>{const s=state();emit(s,at-10001);return s.fix===null&&s.notice==='GPS fix is stale'}],
 ['previous generation ignored',()=>{const s=state();s.generation=2;emit(s,at-10);return s.writes===0&&s.renders===0}],
 ['background reading rejected',()=>{const s=state();s.hidden=true;emit(s,at-10);return s.fix===null}],
 ['pre-resume reading rejected',()=>{const s=state();s.resumedAt=at-5;emit(s,at-10);return s.fix===null}],
 ['post-resume reading accepted',()=>{const s=state();s.resumedAt=at-5;emit(s,at-4);return s.fix.timestampMs===at-4}],
 ['denied reading rejected',()=>{const s=state();s.denied=true;emit(s,at-10);return s.fix===null}],
 ['future timestamp cannot poison watermark',()=>{const s=state();emit(s,at+10);emit(s,at-5);return s.fix.timestampMs===at-5}],
 ['exact age boundary accepted',()=>{const s=state();emit(s,at-10000);return s.fix.timestampMs===at-10000}],
 ['new invalid coordinates fail closed',()=>{const s=state();emit(s,at-10);emit(s,at-5,3,181);return s.fix===null}]
 ];
 return tests.map(([name,fn])=>({name,pass:!!fn()}));
}
const base=read('atlas/modules/202612040055-orient17a-camera.js');
const candidate=read('atlas/modules/20261204-kuiper-r02-camera.js');
const field=read('tools/satnav/field-reliability/state.mjs');
const compass=read('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs');
const before=runCases(base,field,compass),after=runCases(candidate,field,compass);
assert.deepEqual(before.filter(x=>!x.pass).map(x=>x.name),['older stale sample preserves newer fix','older invalid coordinates cannot erase valid fix']);
for(const t of after){assert.ok(t.pass,t.name);console.log('PASS',t.name);}
console.log('Baseline defects reproduced: 2; candidate cases passed:',after.length);
