// CC001-COMPASS-02: run against the actual composed applications.
// Only GPS and DeviceOrientation input boundaries are replaced.
import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
import {spawn} from 'node:child_process';
const engine=process.env.CC001_BROWSER||'chromium';
const port=8873,server=spawn(process.execPath,['tools/satnav/serve.mjs',String(port)],{stdio:'inherit'});
const versions={reference:'202612040127',regression:'202612082107',candidate:'202612082246'};
const views=[[320,568],[375,667],[393,852],[430,932],[568,320],[852,393],[1440,900]];
const at=[-.4,51.55], epoch=Date.UTC(2026,11,8,12);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const snapshot=()=>{const p=document.querySelector('#satnav-compact'),api=p.satnavSurvey,q=id=>document.getElementById(id),a=q('orient17a-arrow'),r=q('orient17a-rose');return {mode:q('satnav-walk-mode').value,tracking:api.isTracking(),stopHidden:q('satnav-walk-stop').hidden,panelOpen:api.isPanelOpen(),target:p.satnavOrientationTarget,pins:api.getPins(),endpoints:api.getEndpoints(),fix:api.getFix(),label:q('orient17a-label')?.textContent,distance:q('orient17a-distance')?.textContent,angle:a?.hasAttribute('hidden')?null:Number((a?.getAttribute('transform')||a?.style.transform||'').match(/rotate\((-?[\d.]+)/)?.[1]),rose:r?.getAttribute('transform'),reason:q('orient17a-reason')?.textContent,watches:window.__cc001Watches,guidance:q('satnav-walk-guidance')?.textContent,mapSame:window.__cc001Map===api.getMap()};};
function checkActive(s){assert.equal(s.mode,'direct');assert.equal(s.tracking,true);assert.equal(s.stopHidden,false);assert.ok(s.target,s.guidance);assert.equal(s.mapSame,true);assert.deepEqual(s.watches,{starts:[1],stops:[]});}
function valid(s){return Number.isFinite(s.angle)&&['Ahead','Behind','Left','Right'].includes(s.label);}
function delta(a,b){return Math.abs(((a-b+540)%360)-180);}
async function hit(page,id){const box=await page.locator('#'+id).boundingBox();assert.ok(box,id);assert.ok(await page.locator('#'+id).evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),id+' hit test');}
async function measure(page){return page.evaluate(()=>{const ids=['search-input','search-btn','gridatlas-menu-bar','g203-native-dock','satnav-compact','orient17a-direction','cc001-compass-close'];const boxes={};for(const id of ids){const e=document.getElementById(id);if(!e||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden')continue;const r=e.getBoundingClientRect();boxes[id]={x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};}return {boxes,overflow:document.documentElement.scrollWidth>innerWidth,instances:document.querySelectorAll('#orient17a-direction').length};});}
function clearance(m,which){const b=m.boxes[which];assert.ok(b,which+' visible');for(const key of ['search-input','search-btn','gridatlas-menu-bar']){const a=m.boxes[key];if(!a)continue;assert.ok(b.y>=a.bottom+7.99 || b.right<=a.x-8 || b.x>=a.right+8,JSON.stringify({which,key,b,a}));}assert.equal(m.overflow,false);assert.equal(m.instances,1);}
async function scenario(browser,version,width,height,baseline=false){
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
  const pos=await point.jsonValue();if(width<900)await page.touchscreen.tap(pos.x,pos.y);else await page.mouse.click(pos.x,pos.y);
  await page.waitForFunction(()=>!!document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()[1]);
  await page.locator('#satnav-walk-mode').selectOption('direct');
  await page.locator('#satnav-walk-start').click();
  await page.clock.setFixedTime(new Date(epoch+500));
  // Construct identical geometry relative to the actual map-selected destination.
  const target=await page.evaluate(()=>document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()[1]);
  const fix=[target[0],target[1]-.00052];
  await page.evaluate(p=>ccFix(p),fix);
  await page.waitForFunction(()=>!!document.querySelector('#satnav-compact').satnavOrientationTarget);
  const before=await page.evaluate(snapshot);checkActive(before);
  if(version===versions.candidate){const m=await measure(page);clearance(m,'satnav-compact');}
  await page.locator('#field-compass-toggle').click();
  const collapsed=await page.evaluate(snapshot);console.log(JSON.stringify({engine,version,width,height,phase:'after-compass',before,collapsed}));
  checkActive(collapsed);if(version!==versions.reference)assert.equal(collapsed.panelOpen,false);
  const values=[];
  for(const [i,heading] of [0,45,90,135,180,225,270,315,359,0,359,315,270,225,180,135,90,45,0].entries()){
   // two observations settle abrupt changes using the real filter, not an injected heading.
   for(let j=0;j<2;j++){await page.clock.setFixedTime(new Date(epoch+1000+i*1000+j*400));await page.evaluate(({fix,heading})=>{ccFix(fix);ccHeading(heading);},{fix,heading});await sleep(280);}
   const s=await page.evaluate(snapshot);checkActive(s);values.push({heading,...s});
  }
  console.log(JSON.stringify({engine,version,width,height,phase:'direction-matrix',values:values.map(({heading,label,distance,angle,reason})=>({heading,label,distance,angle,reason}))}));
  if(version===versions.reference)assert.ok(values.some(valid),'reference must produce valid guidance before candidate comparison');
  if(version===versions.candidate){assert.equal(await page.locator('.cc001-access-note').textContent(),'Check access');assert.ok((await page.locator('#orient17a-reason').textContent()).length>0);const m=await measure(page);console.log(JSON.stringify({phase:'layout',engine,width,height,m}));clearance(m,'orient17a-direction');clearance(m,'cc001-compass-close');await hit(page,'search-input');await hit(page,'search-btn');await hit(page,'cc001-compass-close');assert.ok(values.some(valid));}
  await page.clock.setFixedTime(new Date(epoch+22000));await page.evaluate(p=>{ccFix(p);ccHeading(45,99);},fix);await sleep(300);assert.equal((await page.evaluate(snapshot)).angle,null);
  if(version===versions.candidate){await page.locator('#cc001-compass-close').click();assert.equal(await page.locator('#orient17a-direction').isVisible(),false);checkActive(await page.evaluate(snapshot));await toggle.click();await page.locator('#field-compass-toggle').click();checkActive(await page.evaluate(snapshot));await toggle.click();}
  if(!(await panel.isVisible()))await toggle.click();await page.locator('#satnav-walk-stop').click();assert.equal((await page.evaluate(snapshot)).tracking,false);assert.equal((await page.evaluate(snapshot)).angle,null);
  assert.deepEqual(errors,[]);return values;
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
  try{const broken=await scenario(browser,versions.regression,w,h,true);console.log(JSON.stringify({phase:'baseline',w,h,mismatches:broken.filter((x,i)=>x.label!==reference[i].label).length}));}catch(e){console.log(JSON.stringify({phase:'baseline-failure',w,h,error:String(e)}));}
  if(process.env.CC001_BASELINE_ONLY==='1')continue;
  const candidate=await scenario(browser,versions.candidate,w,h);
  for(let i=0;i<reference.length;i++){const a=reference[i],b=candidate[i];assert.equal(b.label,a.label);assert.equal(b.distance,a.distance);if(a.angle===null)assert.equal(b.angle,null);else assert.ok(Number.isFinite(b.angle)&&delta(a.angle,b.angle)<=.1,JSON.stringify({a,b}));}
  console.log('PASS '+engine+' '+w+'x'+h);
 }catch(e){failures.push({w,h,error:String(e)});console.error(e);}}
 assert.deepEqual(failures,[]);
}finally{await browser?.close();server.kill();}
