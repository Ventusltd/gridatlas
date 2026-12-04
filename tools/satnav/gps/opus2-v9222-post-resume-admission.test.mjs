// CLAUDE OPUS-2 audit of V9.222 (generation 202612041435), TD-1 residual.
// Runs the exact R02 watch-callback body (same extraction as
// kuiper-v9222-admission.test.mjs) with the pinned canonical fixQuality and
// assessFieldState. Expected to FAIL on 915c114.
//
// Defect: R02 sets resumedAt on every return to the foreground and never
// clears it. assessFieldState then classifies any reading with a non-finite
// timestamp as 'awaiting-resume-fix' instead of 'invalid'. holdsFix() only
// recognises 'stale' and 'invalid', so after the first background/foreground
// cycle a timestamp-less reading erases an independently valid post-resume fix
// (V9.221 behaviour). A future-stamped reading is held correctly, which makes
// the two timestamp defects diverge after resume.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createFixOrder} from './kuiper-v9221-fix-order.mjs';
import {holdsFix} from './kuiper-v9222-admission.mjs';
const read=p=>readFileSync(new URL('../../../'+p,import.meta.url),'utf8');
const fieldSrc=read('tools/satnav/field-reliability/state.mjs');
const compassSrc=read('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs');
const quality=new Function(compassSrc.slice(compassSrc.indexOf('export const MAX_AGE_MS'),compassSrc.indexOf('export function guide')).replaceAll('export ','')+';return fixQuality;')();
const assess=new Function(fieldSrc.replace('export function','function')+';return assessFieldState;')();
const generation=process.env.OPUS2_GENERATION||'202612041435';
const source=read(`atlas/modules/${generation}-kuiper-r02-camera.js`);
const body=source.split('watch = navigator.geolocation.watchPosition(position => {')[1].split('      }, error => {')[0];
const callback=new Function('s','position','assess','canonicalQuality','fixOrder','holdsFix',`
  const {active,generation}=s;
  let lastFixMs=s.lastFixMs, notice=s.notice, fix=s.fix;
  const fieldState=f=>assess({tracking:true,hidden:false,resumedAt:s.resumedAt,fix:f,now:s.now,permissionDenied:false},canonicalQuality);
  const setFix=f=>{s.fix=f;fix=f;s.writes++};
  const centreOnFix=()=>{};const compass={fixQuality:canonicalQuality};const Date={now:()=>s.now};
  const render=()=>{s.lastFixMs=lastFixMs;s.notice=notice};
  ${body}
`);
const at=100000;
const state=()=>({active:1,generation:1,lastFixMs:-Infinity,notice:'',fix:null,writes:0,resumedAt:null,now:at});
const emit=(s,timestamp)=>{s.order??=createFixOrder({wall:()=>s.now,monotonic:()=>s.now});
  return callback(s,{timestamp,coords:{longitude:-.12,latitude:51.5,accuracy:3}},assess,quality,s.order,holdsFix);};
const cases=[
  ['control: timestamp-less reading keeps the fix before any resume',s=>{}],
  ['post-resume: future-stamped reading keeps the valid post-resume fix',s=>{s.resumedAt=at-50},at+5000],
  ['post-resume: timestamp-less reading keeps the valid post-resume fix',s=>{s.resumedAt=at-50}],
];
let failed=0;
for(const [name,setup,ts=NaN] of cases){
  const s=state();setup(s);emit(s,at-10);const held=s.fix;
  assert.ok(held&&held.timestampMs===at-10,'precondition: valid fix '+name);
  emit(s,ts);
  const ok=s.fix===held&&s.writes===1&&s.order.last()===at-10;
  console.log(ok?'PASS':'FAIL',name,ok?'':JSON.stringify({fix:s.fix,notice:s.notice}));
  if(!ok)failed++;
}
assert.equal(failed,0,`${failed} TD-1 post-resume case(s) erase a valid fix on ${generation}`);
