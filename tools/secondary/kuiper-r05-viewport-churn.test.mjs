// KUIPER-R05: deterministic stress of the exact native viewport lifecycle.
// Run: node tools/secondary/kuiper-r05-viewport-churn.test.mjs
// No network or MapLibre renderer: this is lifecycle evidence, not device RAM.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../atlas/modules/g203-regional-native-viewport.js',import.meta.url),'utf8');
const start=source.indexOf('    let ukpnViewportEpoch =');
const end=source.indexOf("    map.on('moveend',requestUKPNViewport);",start);
assert.ok(start>=0&&end>start,'native lifecycle must be present');
const make=new Function('map','RUNTIME_STATE','regionalEligible','updateUIState','window','console',source.slice(start,end)+'\nreturn {requestUKPNViewport,read:()=>({wanted:ukpnViewportWanted,loaded:ukpnViewportLoaded,busy:ukpnViewportBusy})};');
let eligible=true,west=0,live=[],data=[],state={},maxLive=0,queries=0,failures=0;
const map={getBounds:()=>({getWest:()=>west,getSouth:()=>51,getEast:()=>west+.1,getNorth:()=>52}),getSource:()=>({setData:fc=>{data=fc.features}})};
const api=make(map,{ukpn_secondary:state},()=>eligible,()=>{},{
  __GRIDATLAS_MODULES__:{ukpnSecondary:{viewportFeatures:()=>new Promise((resolve,reject)=>{
    live.push({resolve,reject,west});queries++;maxLive=Math.max(maxLive,live.length);
  })}}
},{error:()=>{failures++}});
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
const finish=async(fail=false)=>{assert.equal(live.length,1);const p=live.shift();if(fail)p.reject(Error('injected failure'));else p.resolve([p.west]);await flush()};
const request=()=>api.requestUKPNViewport();
for(let i=0;i<1000;i++){
  const base=i*10;
  eligible=true;west=base+1;request();
  assert.equal(live.length,1);
  for(let j=2;j<=8;j++){west=base+j;request();assert.equal(live.length,1)}
  // Obsolete results must never render; only the last requested window is queried.
  const before=data.slice();
  await finish();assert.deepEqual(data,before);assert.equal(live[0].west,base+8);
  if(i%3===0){
    eligible=false;request();assert.deepEqual(data,[]);assert.equal(state.loaded,false);
    await finish();assert.deepEqual(data,[]);assert.equal(live.length,0);
    eligible=true;request();await finish();assert.deepEqual(data,[base+8]);
  }else if(i%3===1){
    await finish(true);assert.deepEqual(data,[]);assert.equal(state.loaded,false);
    request();await finish();assert.deepEqual(data,[base+8]);
  }else{
    await finish();assert.deepEqual(data,[base+8]);
  }
  assert.equal(live.length,0);assert.equal(api.read().wanted,null);assert.equal(api.read().busy,false);
  assert.equal(state.loading,false);assert.equal(state.loaded,true);
  request();assert.equal(live.length,0,'same loaded window should not query again');
}
eligible=false;request();assert.deepEqual(data,[]);assert.equal(api.read().loaded,null);
assert.equal(maxLive,1);assert.equal(failures,333);
console.log(JSON.stringify({cycles:1000,queries,maxLive,failures,finalFeatures:data.length,finalPending:live.length}));
