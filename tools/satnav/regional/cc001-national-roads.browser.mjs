import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium,webkit} from 'playwright';

const engine=process.env.RN08_BROWSER;
assert.ok(['chromium','webkit'].includes(engine));
const engineOptions=engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}: {};
const browser=await ({chromium,webkit})[engine].launch(engineOptions);
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
// Installed before navigation, only in this test context. No product control.
await page.addInitScript(()=>{
 window.__RN11_BEFORE_SET_DATA__=details=>new Promise(resolve=>{
  window.__RN11_GATE__={...details,pending:true,release(){
   this.pending=false;
   resolve();
  }};
 });
});
const diagnostics=[],pageErrors=[];
const record=x=>{if(diagnostics.length>=80)diagnostics.shift();diagnostics.push(x);};
page.on('pageerror',e=>{pageErrors.push(String(e));record(String(e));});
page.on('console',m=>{if(m.type()==='error')record(m.text());});
page.on('requestfailed',r=>record(r.failure()?.errorText+' '+r.url()));
page.on('response',r=>{if(r.status()>=400)record(r.status()+' '+r.url());});
const oldIds=['motorways','trunk_roads','primary_roads'];
const input=id=>'#scada-ui-container input[data-layer-id="'+id+'"]';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Linux CI browser-tree PSS includes engine renderer, GPU and worker processes.
// It is a regression proxy at phone viewport, not a physical mobile heap measurement.
function browserPss(){
 const byProcess={};
 function visit(pid,root=false){
  try{
   const childPids=readFileSync('/proc/'+pid+'/task/'+pid+'/children','utf8').trim().split(/\s+/).filter(Boolean);
   if(!root){
    const command=readFileSync('/proc/'+pid+'/cmdline','utf8');
    const type=command.match(/(?:^|\0)--type=([^\0]+)/)?.[1];
    // Output process roles only, not client paths, flags or environment.
    const role=type==='renderer'?'renderer':type==='gpu-process'?'gpu':type==='utility'?'utility':
     /WebKitWebProcess/.test(command)?'webkit-web':/WebKitNetworkProcess/.test(command)?'webkit-network':'unknown';
    const pss=Number(readFileSync('/proc/'+pid+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+) kB$/m)?.[1]??0);
    byProcess[role]=(byProcess[role]??0)+pss;
   }
   for(const child of childPids)visit(child);
  }catch(e){if(e.code!=='ENOENT'&&e.code!=='ESRCH')throw e;}
 }
 visit(process.pid,true);
 return {total:Object.values(byProcess).reduce((a,b)=>a+b,0),byProcess};
}
let peak,timer;
try{
 await page.goto('http://127.0.0.1:8873/atlas/v/cc001-rn08-national-roads/',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForFunction(()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-national_roads'),null,{timeout:120000});
 await page.waitForSelector('#gridatlas-menu-bar',{state:'attached'});
 const baseline=await page.evaluate(ids=>{
  const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
  return ids.map(id=>[id,!!map.getLayer('l-'+id),map.getLayoutProperty('l-'+id,'visibility'),document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]').checked]);
 },oldIds);
 assert.ok(baseline.every(x=>x[1]));
 assert.equal(await page.locator(input('national_roads')).count(),1);
 const button=page.locator('#gridatlas-dash-toggle');
 const national=page.locator(input('national_roads'));
 const panel=async(collapsed)=>{
  await page.waitForFunction(()=>typeof window.__GRIDATLAS_DASH__?.collapsed==='boolean');
  if(await page.evaluate(()=>window.__GRIDATLAS_DASH__.collapsed)!==collapsed)await button.click();
  await page.waitForFunction(value=>window.__GRIDATLAS_DASH__.collapsed===value,collapsed);
 };
 const open=()=>panel(false),close=()=>panel(true);
 const setControl=async(control,wanted)=>{
  // The dock overlaps the scroll edge. Bring the real control into the
  // middle of the Layers scroller, then require a genuine pointer hit.
  await control.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
  await control.setChecked(wanted);
 };
 const select=async(wanted)=>{await open();await setControl(national,wanted);await close();};
 const memoryFailures=[];
 const pssLimitKiB=192*1024; // provisional incremental CI envelope, not a phone guarantee
 for(const [name,position] of [['Lincolnshire',[-0.3,53.12]],['London',[-0.1278,51.5074]]]){
  await page.evaluate(p=>{const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();map.jumpTo({center:p,zoom:13,bearing:0,pitch:0});},position);
  await page.waitForFunction(()=>{
   const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
   return !map.isMoving()&&map.areTilesLoaded();
  },null,{timeout:30000});
  // Settle normal basemap activity with National Roads off at the *same*
  // centre and zoom. This control is not a substitution for the memory gate.
  await sleep(3000);
  const baselinePss=browserPss(); const before=baselinePss.total;
  assert.ok(before>0,'browser memory instrumentation unavailable');
  peak=baselinePss;
  const observe=()=>{
   const snapshot=browserPss();
   if(snapshot.total>peak.total)peak=snapshot;
   return snapshot;
  };
  timer=setInterval(observe,100);
  await page.evaluate(()=>{delete window.__RN11_GATE__;});
  await select(true);
  await page.waitForFunction(()=>window.__RN11_GATE__?.pending||window.__RN08_ROADS__?.phase==='failed',null,{timeout:180000});
  const gate=await page.evaluate(()=>{
   const g=window.__RN11_GATE__;
   const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
   const data=map.getSource('src-national_roads').serialize().data;
   return {pending:g?.pending,blobBytes:g?.blobBytes,
    workerTerminationRequestedAt:g?.workerTerminationRequestedAt,barrierEnteredAt:g?.barrierEnteredAt,
    sourceEmpty:data?.type==='FeatureCollection'&&data.features.length===0,status:window.__RN08_ROADS__?.phase};
  });
  assert.equal(gate.pending,true,JSON.stringify(gate));
  assert.equal(gate.sourceEmpty,true,'National Roads source must remain empty before submission');
  assert.ok(gate.blobBytes>0&&Number.isFinite(gate.workerTerminationRequestedAt)&&gate.workerTerminationRequestedAt<=gate.barrierEnteredAt);
  // A short, matched hold allows the periodic sampler to observe this phase.
  // The actual duration is reported; it is not evidence that memory was freed.
  await sleep(250);
  const sampleStartedAt=Date.now();
  const preSubmitPss=observe();
  const sampleEndedAt=Date.now();
  const releasedAt=await page.evaluate(()=>{
   const g=window.__RN11_GATE__;
   if(!g?.pending)throw new Error('RN11 barrier no longer pending');
   const now=performance.now();
   g.release();
   return now;
  });
  console.log(JSON.stringify({engine,name,phase:'pre-submit',measurement:'linux-browser-tree-pss-kib',
   before,preSubmit:preSubmitPss.total,preSubmitIncrease:preSubmitPss.total-before,roles:preSubmitPss.byProcess,
   ...gate,releasedAt,barrierHeldMs:releasedAt-gate.barrierEnteredAt,sampleStartedAt,sampleEndedAt,limit:pssLimitKiB}));
  await page.waitForFunction(()=>['ready','failed'].includes(window.__RN08_ROADS__?.phase),null,{timeout:180000});
  const m=await page.evaluate(()=>window.__RN08_ROADS__);
  const submittedPss=observe();
  console.log(JSON.stringify({engine,name,...m}));assert.equal(m.phase,'ready',JSON.stringify(m));
  assert.ok(m.rn11PreSubmit?.barrierHeldMs>=250&&m.rn11PreSubmit.barrierResumedAt<=m.submittedAt,'RN11 barrier must precede submission');
  assert.ok(m.features>0);assert.equal(m.unresolved,0);assert.equal(m.missing,0);assert.equal(m.affected,0);
  assert.ok(m.bytes<=16_000_000&&m.rows<=400_000&&m.chars<=40_000_000&&m.vertices<=250_000);
  const rendered=await (await page.waitForFunction(()=>{
   const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
   const n=map.queryRenderedFeatures({layers:['l-national_roads']}).length;
   return n?{visibleFeatures:n,firstObservedRenderMs:performance.now()-window.__RN08_ROADS__.submittedAt}:null;
  },null,{timeout:60000})).jsonValue();
  const renderedPss=observe();
  console.log(JSON.stringify({engine,name,phase:'render',...rendered}));
  const pos=await (await page.waitForFunction(()=>{
   const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
   const c=map.getCanvas(),r=c.getBoundingClientRect();
   const layers=map.getStyle().layers.filter(l=>l.id.startsWith('l-')&&l.layout?.visibility==='visible').map(l=>l.id);
   for(let y=40;y<r.height-40;y+=3)for(let x=15;x<r.width-15;x+=3){
    const px=x+r.left,py=y+r.top;
    if(document.elementFromPoint(px,py)!==c)continue;
    const f=map.queryRenderedFeatures([x,y],{layers})[0];
    if(f?.layer.id==='l-national_roads')return {x:px,y:py,id:f.properties.osm_id};
   }
   return null;
  },null,{timeout:15000})).jsonValue();
  await page.touchscreen.tap(pos.x,pos.y);
  await page.waitForFunction(id=>Array.from(document.querySelectorAll('.maplibregl-popup-content')).some(el=>el.textContent.includes('OSM way '+id)&&el.textContent.includes('OpenStreetMap contributors')),pos.id,{timeout:10000});
  assert.equal(await page.locator('.maplibregl-canvas').count(),1);
  await page.locator('.maplibregl-popup :is(button.close,button.maplibregl-popup-close-button):visible').click();
  await page.waitForSelector('.maplibregl-popup-content',{state:'detached'});
  await select(false);
  await page.waitForFunction(()=>document.querySelector('#satnav-compact').satnavSurvey.getMap().getSource('src-national_roads').serialize().data.features.length===0,null,{timeout:10000});
  await sleep(1000);const after1s=observe();
  await sleep(4000);const after5s=observe();
  clearInterval(timer);timer=undefined;
  console.log(JSON.stringify({engine,name,phase:'memory',measurement:'linux-browser-tree-pss-kib',before,preSubmit:preSubmitPss.total,preSubmitIncrease:preSubmitPss.total-before,submitted:submittedPss.total,rendered:renderedPss.total,peak:peak.total,after1s:after1s.total,after5s:after5s.total,peakIncrease:peak.total-before,retainedIncrease5s:after5s.total-before,roles:{baseline:baselinePss.byProcess,preSubmit:preSubmitPss.byProcess,submitted:submittedPss.byProcess,rendered:renderedPss.byProcess,peak:peak.byProcess,after5s:after5s.byProcess},limit:pssLimitKiB,selectedWay:pos.id}));
  if(peak.total-before>pssLimitKiB)memoryFailures.push({name,peakIncrease:peak.total-before});
 }
 const after=await page.evaluate(ids=>{
  const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
  return ids.map(id=>[id,!!map.getLayer('l-'+id),map.getLayoutProperty('l-'+id,'visibility'),document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]').checked]);
 },oldIds);
 assert.deepEqual(after,baseline);
 // Verify independent controls, not just unchanged initial visibility.
 await open();
 for(const id of oldIds){
  const legacy=page.locator(input(id));
  const checked=await legacy.isChecked();
  await setControl(legacy,!checked);
  assert.equal(await page.evaluate(id=>document.querySelector('#satnav-compact').satnavSurvey.getMap().getLayoutProperty('l-'+id,'visibility'),id),!checked?'visible':'none');
  assert.equal(await national.isChecked(),false);
  await setControl(legacy,checked);
 }
 assert.deepEqual(pageErrors,[]);
 assert.deepEqual(memoryFailures,[],'browser process tree exceeded the provisional incremental memory envelope');
} catch(error) {
 const state=await page.evaluate(()=>({status:window.__RN08_ROADS__,router:document.body?.dataset.gridatlasRouter,text:document.querySelector('#gridatlas-loader')?.textContent?.slice(0,320),layers:Array.from(document.querySelectorAll('#scada-ui-container input[data-layer-id]')).length,hasMenu:!!document.querySelector('#gridatlas-menu-bar')})).catch(()=>null);
 console.error(JSON.stringify({engine,state,diagnostics}));
 throw error;
} finally {clearInterval(timer);await browser.close();}
