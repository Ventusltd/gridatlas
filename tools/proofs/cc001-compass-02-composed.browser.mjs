// CC001-COMPASS-02: run against the actual composed applications.
// Only GPS and DeviceOrientation input boundaries are replaced.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {spawn} from 'node:child_process';
const engine=process.env.CC001_BROWSER||'chromium';
const port=8873,server=spawn(process.execPath,['tools/satnav/serve.mjs',String(port)],{stdio:'inherit'});
const versions={reference:'202612040127',regression:'202612082107',candidate:process.env.CC001_CANDIDATE_GENERATION||'202612082246'};
// Run the requested focused mobile comparison first; all seven inherited viewports remain mandatory.
const views=[[393,852],[320,568],[375,667],[430,932],[568,320],[852,393],[1440,900]];
const at=[-.4,51.55], epoch=Date.UTC(2026,11,8,12);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const snapshot=(version)=>{
 const p=document.querySelector('#satnav-compact'),api=p.satnavSurvey,q=id=>document.getElementById(id),a=q('orient17a-arrow'),r=q('orient17a-rose');
 const svgTransform=a?.getAttribute('transform')??null,cssRotation=a?.style.transform??null,hiddenAttribute=a?.hasAttribute('hidden')??null;
 const computedTransform=a?getComputedStyle(a).transform:null;
 const parseRotation=value=>{const match=value?.match(/^rotate\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(?:deg|\s|\))/i);return match&&Number.isFinite(Number(match[1]))?Number(match[1]):null;};
 const historical=version==='202612040127';
 // Historical SVG root uses an expando .hidden property and CSS rotation.
 // Read that calculation even when its original hidden attribute persists.
 // All later cartridges must expose the real SVG rotation independently.
 const angle=parseRotation(historical?cssRotation:svgTransform);
 const pointer=a?.querySelector('path'),rect=pointer?.getBoundingClientRect();
 // Verify the rendered path's rotation in its parent SVG coordinate system.
 // WebKit correctly applies an SVG transform attribute without exposing it as CSS.
 // The screen matrices cancel viewBox, page positioning and ancestor transforms.
 const pathMatrix=pointer?.getScreenCTM?.(),parentMatrix=a?.parentElement?.getScreenCTM?.();
 let renderedMatrix=null,renderedAngle=null;
 if(pathMatrix&&parentMatrix){
  const m=parentMatrix.inverse().multiply(pathMatrix);
  renderedMatrix=[m.a,m.b,m.c,m.d,m.e,m.f];
  if(renderedMatrix.every(Number.isFinite)&&Math.abs(m.a*m.d-m.b*m.c)>1e-9)renderedAngle=Math.atan2(m.b,m.a)*180/Math.PI;
 }
 const computedVisibility=a?getComputedStyle(a).visibility:null;
 let visible=!!(pointer&&rect&&rect.width>0&&rect.height>0&&rect.right>0&&rect.bottom>0&&rect.left<innerWidth&&rect.top<innerHeight);
 for(let node=pointer;visible&&node;node=node.parentElement){const style=getComputedStyle(node);if(style.display==='none'||style.visibility!=='visible'||Number(style.opacity)===0||node.hasAttribute('hidden'))visible=false;}
 return {mode:q('satnav-walk-mode').value,tracking:api.isTracking(),stopHidden:q('satnav-walk-stop').hidden,panelOpen:api.isPanelOpen(),target:p.satnavOrientationTarget,pins:api.getPins(),endpoints:api.getEndpoints(),fix:api.getFix(),label:q('orient17a-label')?.textContent,distance:q('orient17a-distance')?.textContent,angle,svgTransform,cssRotation,hiddenAttribute,computedTransform,computedVisibility,visible,renderedAngle,renderedMatrix,rose:r?.getAttribute('transform'),reason:q('orient17a-reason')?.textContent,watches:window.__cc001Watches,guidance:q('satnav-walk-guidance')?.textContent,mapSame:window.__cc001Map===api.getMap()};
};
function checkActive(s){assert.equal(s.mode,'direct');assert.equal(s.tracking,true);assert.equal(s.stopHidden,false);assert.ok(s.target,s.guidance);assert.equal(s.mapSame,true);assert.deepEqual(s.watches,{starts:[1],stops:[]});}
function valid(s){return Number.isFinite(s.angle)&&['Ahead','Behind','Left','Right'].includes(s.label);}
function delta(a,b){return Math.abs(((a-b+540)%360)-180);}
async function hit(page,id){const box=await page.locator('#'+id).boundingBox();assert.ok(box,id);assert.ok(await page.locator('#'+id).evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),id+' hit test');}
async function measure(page){return page.evaluate(()=>{const ids=['search-input','search-btn','gridatlas-menu-bar','g203-native-dock','satnav-compact','orient17a-direction','cc001-compass-close'];const boxes={};for(const id of ids){const e=document.getElementById(id);if(!e||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')continue;const r=e.getBoundingClientRect();boxes[id]={x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};}return {boxes,overflow:document.documentElement.scrollWidth>innerWidth,instances:document.querySelectorAll('#orient17a-direction').length};});}
function clearance(m,which){const b=m.boxes[which];assert.ok(b,which+' visible');for(const key of ['search-input','search-btn','gridatlas-menu-bar']){const a=m.boxes[key];if(!a)continue;assert.ok(b.y>=a.bottom+7.99 || b.right<=a.x-8 || b.x>=a.right+8,JSON.stringify({which,key,b,a}));}assert.equal(m.overflow,false);assert.equal(m.instances,1);}
async function scenario(browser,version,width,height,shared=null){
 const context=await browser.newContext({viewport:{width,height},hasTouch:width<900,isMobile:width<900});
 await context.addInitScript(()=>{let id=0;const watches=new Map();window.__cc001Watches={starts:[],stops:[]};Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition(success){watches.set(++id,success);window.__cc001Watches.starts.push(id);return id;},clearWatch(i){watches.delete(i);window.__cc001Watches.stops.push(i);}}});window.DeviceOrientationEvent=class{static async requestPermission(){return 'granted';}};window.ccFix=(p,accuracy=4,age=0)=>{for(const f of watches.values())f({coords:{longitude:p[0],latitude:p[1],accuracy},timestamp:Date.now()-age});};window.ccHeading=(heading,accuracy=3)=>{const e=new Event('deviceorientation');for(const [k,v] of Object.entries({beta:0,gamma:0,webkitCompassHeading:heading,webkitCompassAccuracy:accuracy,timeStamp:Date.now()}))Object.defineProperty(e,k,{value:v});window.dispatchEvent(e);};});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(String(e)));
 try{
  // Install before module imports: createEventClock captures Date.now at construction.
  await page.clock.setFixedTime(new Date(epoch));
  await page.goto('http://127.0.0.1:'+port+'/atlas/v/'+version+'/',{waitUntil:'domcontentloaded',timeout:90000});
  await page.waitForFunction(()=>{const p=document.querySelector('#satnav-compact');return p?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-start')&&document.querySelector('#field-compass-toggle');},{},{timeout:120000});
  await page.evaluate(()=>{window.__cc001Map=document.querySelector('#satnav-compact').satnavSurvey.getMap();window.__cc001Map.jumpTo({center:[-.4,51.55],zoom:16,bearing:0,pitch:0});});
  const toggle=page.locator('#satnav-toggle'),panel=page.locator('#satnav-compact');
  if(!(await panel.isVisible()))await toggle.click();
  await page.locator('#satnav-location').click();
  await page.evaluate(p=>ccFix(p),at);
  await page.locator('#satnav-to').click();
  const point=await page.waitForFunction(()=>{const m=window.__cc001Map,c=m.getCanvas(),r=c.getBoundingClientRect();if(m.isMoving())return null;for(const x of [.8,.7,.6,.9])for(const y of [.48,.6,.7,.35]){const px=r.left+x*r.width,py=r.top+y*r.height;if(document.elementFromPoint(px,py)===c)return {x:px,y:py};}return null;},{},{timeout:20000});
  const pos=shared?.pos??await point.jsonValue();assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)===window.__cc001Map.getCanvas(),pos),'identical destination tap must reach the map');if(width<900)await page.touchscreen.tap(pos.x,pos.y);else await page.mouse.click(pos.x,pos.y);
  await page.waitForFunction(()=>!!document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()[1]);
  await page.locator('#satnav-walk-mode').selectOption('direct');
  await page.locator('#satnav-walk-start').click();
  await page.clock.setFixedTime(new Date(epoch+500));
  // Construct identical geometry relative to the actual map-selected destination.
  const target=await page.evaluate(()=>document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()[1]);
  if(shared)assert.deepEqual(target,shared.target,'identical destination coordinates');
  const fix=shared?.fix??[target[0],target[1]-.00052];
  await page.evaluate(p=>ccFix(p),fix);
  await page.waitForFunction(()=>!!document.querySelector('#satnav-compact').satnavOrientationTarget);
  const before=await page.evaluate(snapshot,version);checkActive(before);
  if(version===versions.candidate){const m=await measure(page);clearance(m,'satnav-compact');}
  await page.locator('#field-compass-toggle').click();
  const collapsed=await page.evaluate(snapshot,version);console.log(JSON.stringify({engine,version,width,height,phase:'after-compass',before,collapsed}));
  checkActive(collapsed);if(version!==versions.reference)assert.equal(collapsed.panelOpen,false);
  const values=[];
  for(const [i,heading] of [0,45,90,135,180,225,270,315,359,0,359,315,270,225,180,135,90,45,0].entries()){
   // two observations settle abrupt changes using the real filter, not an injected heading.
   for(let j=0;j<2;j++){await page.clock.setFixedTime(new Date(epoch+1000+i*1000+j*400));await page.evaluate(({fix,heading})=>{ccFix(fix);ccHeading(heading);},{fix,heading});await sleep(280);}
   const s=await page.evaluate(snapshot,version);checkActive(s);values.push({heading,...s});
  }
  console.log(JSON.stringify({engine,version,width,height,phase:'direction-matrix',values:values.map(({heading,label,distance,angle,reason,svgTransform,cssRotation,hiddenAttribute,computedTransform,computedVisibility,visible,renderedAngle,renderedMatrix})=>({heading,label,distance,angle,reason,svgTransform,cssRotation,hiddenAttribute,computedTransform,computedVisibility,visible,renderedAngle,renderedMatrix}))}));
  if(version===versions.reference){assert.ok(values.some(valid),'reference must produce valid guidance before candidate comparison');for(const label of ['Ahead','Behind','Left','Right'])assert.ok(values.some(s=>valid(s)&&s.label===label),'reference must produce '+label);console.log(JSON.stringify({phase:'reference-svg-diagnosis',engine,width,height,finiteAngles:values.filter(valid).length,hiddenAttributeWithFiniteCssAngle:values.filter(s=>valid(s)&&s.hiddenAttribute&&s.cssRotation&&!s.visible).length}));}
  if(version===versions.candidate){assert.equal(await page.locator('.cc001-access-note').textContent(),'Check access');assert.ok((await page.locator('#orient17a-reason').textContent()).length>0);const m=await measure(page);console.log(JSON.stringify({phase:'layout',engine,width,height,m}));clearance(m,'orient17a-direction');clearance(m,'cc001-compass-close');await hit(page,'search-input');await hit(page,'search-btn');await hit(page,'cc001-compass-close');assert.ok(values.some(valid));for(const s of values){if(valid(s)){assert.equal(s.hiddenAttribute,false,JSON.stringify(s));assert.equal(s.visible,true,JSON.stringify(s));assert.ok(s.svgTransform&&Number.isFinite(s.renderedAngle)&&delta(s.renderedAngle,s.angle)<=.1,JSON.stringify(s));const t=s.angle*Math.PI/180,c=Math.cos(t),n=Math.sin(t),expected=[c,n,-n,c,60-60*c+60*n,60-60*n-60*c];assert.ok(s.renderedMatrix?.length===6&&s.renderedMatrix.every((v,i)=>Math.abs(v-expected[i])<=.01),JSON.stringify({expected,s}));}else assert.equal(s.visible,false,JSON.stringify(s));}}
  await page.clock.setFixedTime(new Date(epoch+22000));await page.evaluate(p=>{ccFix(p);ccHeading(45,99);},fix);await sleep(300);const invalid=await page.evaluate(snapshot,version);assert.equal(invalid.angle,null);assert.equal(invalid.visible,false);if(version===versions.candidate)assert.equal(invalid.hiddenAttribute,true);
  if(version===versions.candidate){await page.locator('#cc001-compass-close').click();assert.equal(await page.locator('#orient17a-direction').isVisible(),false);checkActive(await page.evaluate(snapshot,version));await toggle.click();await page.locator('#field-compass-toggle').click();checkActive(await page.evaluate(snapshot,version));await toggle.click();}
  if(!(await panel.isVisible()))await toggle.click();await page.locator('#satnav-walk-stop').click();assert.equal((await page.evaluate(snapshot,version)).tracking,false);assert.equal((await page.evaluate(snapshot,version)).angle,null);
  if(version===versions.candidate&&process.env.CC001_LOCAL_SURVEY==='1'){
   // Native imported plan and existing watch, not a second map or mocked navigation engine.
   await page.clock.setFixedTime(new Date(epoch+30000));
   await page.evaluate(()=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[-.4,51.55],[-.4,51.55052],[-.3992,51.55052]]));
   if(!(await panel.isVisible()))await toggle.click();
   await page.locator('#satnav-walk-start').click();
   await page.clock.setFixedTime(new Date(epoch+30500));
   await page.evaluate(()=>ccFix([-.4,51.55]));
   const guidance=page.locator('#satnav-walk-guidance');
   await page.waitForFunction(()=>document.querySelector('#satnav-walk-guidance').textContent.includes('Planned right turn at waypoint'),{},{timeout:10000});
   assert.match(await guidance.textContent(),/Waypoint 1 of 2.*58 m to waypoint.*Planned right turn at waypoint.*58 m away.*check access/);
   const beforeOffline=await page.evaluate(()=>({map:window.__cc001Map===document.querySelector('#satnav-compact').satnavSurvey.getMap(),watches:structuredClone(window.__cc001Watches)}));
   await context.setOffline(true);
   await page.clock.setFixedTime(new Date(epoch+31000));await page.evaluate(()=>ccFix([-.4,51.55]));
   assert.match(await guidance.textContent(),/Planned right turn at waypoint/);
   for(const ms of [32000,33000,34000]){await page.clock.setFixedTime(new Date(epoch+ms));await page.evaluate(()=>ccFix([-.4,51.55052]));}
   assert.match(await guidance.textContent(),/Waypoint 2 of 2/);
   assert.doesNotMatch(await guidance.textContent(),/Planned right turn at waypoint/);
   const afterOffline=await page.evaluate(()=>({map:window.__cc001Map===document.querySelector('#satnav-compact').satnavSurvey.getMap(),watches:structuredClone(window.__cc001Watches)}));
   assert.deepEqual(afterOffline,beforeOffline);assert.equal(afterOffline.map,true);
   await context.setOffline(false);
   await page.locator('#satnav-walk-stop').click();
   console.log('PASS local offline survey turns '+engine+' '+width+'x'+height);
  }
  assert.deepEqual(errors,[]);return {values,pos,target,fix};
 }finally{await context.close();}
}
let browser;
try{
 for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:'+port+'/atlas/v/'+versions.reference+'/')).ok)break;}catch{}await sleep(1000);}
 browser=await (engine==='webkit'?webkit:chromium).launch(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
 const failures=[];
 for(const [w,h] of views){try{
  const reference=await scenario(browser,versions.reference,w,h);
  // Expected regression is recorded separately from the candidate gate.
  try{const broken=await scenario(browser,versions.regression,w,h,reference);console.log(JSON.stringify({phase:'baseline',w,h,mismatches:broken.values.filter((x,i)=>x.label!==reference.values[i].label).length}));}catch(e){console.log(JSON.stringify({phase:'baseline-failure',w,h,error:String(e)}));}
  if(process.env.CC001_BASELINE_ONLY==='1')continue;
  const candidate=await scenario(browser,versions.candidate,w,h,reference);
  assert.equal(candidate.values.length,reference.values.length);
  for(let i=0;i<reference.values.length;i++){const a=reference.values[i],b=candidate.values[i];assert.equal(b.label,a.label);assert.equal(b.distance,a.distance);assert.deepEqual(b.fix,a.fix);assert.deepEqual(b.target,a.target);if(a.angle===null){assert.equal(b.angle,null);assert.equal(b.visible,false);}else{assert.ok(Number.isFinite(b.angle)&&delta(a.angle,b.angle)<=.1,JSON.stringify({a,b}));assert.equal(b.visible,true,JSON.stringify({a,b}));}}
  console.log('PASS '+engine+' '+w+'x'+h);
 }catch(e){failures.push({w,h,error:String(e)});console.error(e);if(w===393&&h===852)break;}}
 assert.deepEqual(failures,[]);
}finally{await browser?.close();server.kill();}
