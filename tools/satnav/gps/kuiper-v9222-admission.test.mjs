// V9.222 TD-1: the exact R02 watch-callback body from each cartridge is run
// with the pinned canonical fixQuality/assessFieldState. V9.221 must fail the
// TD-1 cases (defect reproduced); V9.222 must pass every case, including the
// 14 inherited R02 cases. Callback-level test, not browser or device acceptance.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createFixOrder} from './kuiper-v9221-fix-order.mjs';
import {holdsFix} from './kuiper-v9222-admission.mjs';
const read=p=>readFileSync(new URL('../../../'+p,import.meta.url),'utf8');
const fieldSrc=read('tools/satnav/field-reliability/state.mjs');
const compassSrc=read('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs');
const quality=new Function(compassSrc.slice(compassSrc.indexOf('export const MAX_AGE_MS'),compassSrc.indexOf('export function guide')).replaceAll('export ','')+';return fixQuality;')();
const assess=new Function(fieldSrc.replace('export function','function')+';return assessFieldState;')();

function harness(source){
 const body=source.split('watch = navigator.geolocation.watchPosition(position => {')[1].split('      }, error => {')[0];
 const callback=new Function('s','position','assess','canonicalQuality','fixOrder','holdsFix',`
   const {active,generation}=s;
   let lastFixMs=s.lastFixMs, notice=s.notice, fix=s.fix;
   const fieldState=f=>assess({tracking:s.tracking,hidden:s.hidden,resumedAt:s.resumedAt,fix:f,now:s.now,permissionDenied:s.denied},canonicalQuality);
   const setFix=f=>{s.fix=f;fix=f;s.writes++};
   const centreOnFix=()=>{s.centres++};
   const render=()=>{s.lastFixMs=lastFixMs;s.notice=notice;s.renders++};
   ${body}
 `);
 const at=100000;
 const position=(timestamp,accuracy=3,longitude=-.12)=>({timestamp,coords:{longitude,latitude:51.5,accuracy}});
 const state=()=>({active:1,generation:1,lastFixMs:-Infinity,notice:'',fix:null,writes:0,centres:0,renders:0,tracking:true,hidden:false,resumedAt:null,denied:false,now:at,mono:at});
 const emit=(s,...args)=>{s.order??=createFixOrder({wall:()=>s.now,monotonic:()=>s.mono});return callback(s,position(...args),assess,quality,s.order,holdsFix);};
 const q=(s,now)=>quality(s.fix,now);
 const inherited=[
 ['older stale sample preserves newer fix',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at-11000);return s.fix===b&&s.writes===1}],
 ['older invalid coordinates cannot erase valid fix',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at-20,3,181);return s.fix===b&&s.writes===1}],
 ['duplicate poor reading ignored',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at-10,75);return s.fix===b&&s.writes===1}],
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
 ['new invalid coordinates fail closed',()=>{const s=state();emit(s,at-10);emit(s,at-5,3,181);return s.fix===null}],
 ];
 const td1=[
 // TD-1 defect cases: V9.221 erased the fix.
 ['TD1 future-stamped reading keeps the valid fix',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at+5000);return s.fix===b&&s.writes===1&&s.order.last()===at-10},true],
 ['TD1 timestamp-less reading keeps the valid fix',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,NaN);return s.fix===b&&s.writes===1&&s.order.last()===at-10},true],
 ['TD1 held fix still expires on its own timestamp',()=>{const s=state();emit(s,at-10);emit(s,at+5000);return s.fix?.timestampMs===at-10&&q(s,at+9990)==='usable'&&q(s,at+9991)==='stale'},true],
 // Boundaries that must hold on both versions.
 ['rejected future reading never commits the watermark',()=>{const s=state();emit(s,at-10);emit(s,at+5000);emit(s,at-5);return s.fix.timestampMs===at-5&&s.order.last()===at-5}],
 ['future reading cannot revive an expired fix',()=>{const s=state();emit(s,at-10);s.now=s.mono=at+10000;emit(s,at+20000);return s.fix===null}],
 ['delayed reading ignored, fix kept',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at-500);return s.fix===b&&s.writes===1}],
 ['duplicate timestamp ignored, fix kept',()=>{const s=state();emit(s,at-10);const b=s.fix;emit(s,at-10);return s.fix===b&&s.writes===1}],
 ['new invalid accuracy fails closed',()=>{const s=state();emit(s,at-10);emit(s,at-5,-1);return s.fix===null}],
 ['background future reading fails closed',()=>{const s=state();emit(s,at-10);s.hidden=true;emit(s,at+5000);return s.fix===null}],
 ['denied future reading fails closed',()=>{const s=state();emit(s,at-10);s.denied=true;emit(s,at+5000);return s.fix===null}],
 ['backward clock correction recovers with a fresh fix',()=>{const s=state();emit(s,at-10);s.now=at-3600000+1000;s.mono=at+1000;emit(s,s.now-5);return s.fix.timestampMs===at-3600000+995}],
 ['forward clock correction expires the old-domain fix',()=>{const s=state();emit(s,at-10);s.now=at+3600000;s.mono=at+1000;emit(s,at-5);return s.fix===null}],
 ['suspension then recovery: first post-resume fix accepted',()=>{const s=state();emit(s,at-10);s.fix=null;s.resumedAt=at+2000;s.now=s.mono=at+2500;emit(s,at+1990);const a=s.fix===null;emit(s,at+2400);return a&&s.fix.timestampMs===at+2400}],
 ];
 const run=list=>list.map(([name,fn,defect])=>({name,defect:!!defect,pass:!!fn()}));
 return {inherited:run(inherited),td1:run(td1)};
}

const before=harness(read('atlas/modules/202612041230-kuiper-r02-camera.js'));
const after=harness(read('atlas/modules/202612041435-kuiper-r02-camera.js'));
for(const t of before.inherited)assert.ok(t.pass,'V9.221 inherited: '+t.name);
for(const t of before.td1){
 if(t.defect){assert.equal(t.pass,false,'V9.221 should reproduce: '+t.name);console.log('REPRODUCED on V9.221:',t.name);}
 else assert.ok(t.pass,'V9.221 boundary: '+t.name);
}
for(const t of [...after.inherited,...after.td1]){assert.ok(t.pass,'V9.222: '+t.name);console.log('PASS V9.222',t.name);}
console.log(`V9.222 R02 admission: ${after.inherited.length} inherited + ${after.td1.length} TD-1/time cases pass; ${before.td1.filter(t=>t.defect).length} TD-1 defects reproduced on V9.221`);
