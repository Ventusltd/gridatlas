import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {resolve,extname} from 'node:path';
import {chromium,webkit} from 'playwright';
const gen='202612082107', root=resolve('.'), mod='atlas/modules/202612082107-circular-steering.js';
const current=JSON.parse(await readFile('atlas/v/'+gen+'/current.json','utf8'));
const old=JSON.parse(await readFile('atlas/v/202612062355/current.json','utf8'));
assert.deepEqual(current.shell,old.shell);assert.deepEqual(current.cartridge_order,old.cartridge_order);
for(const c of current.cartridges){const b=await readFile(resolve('atlas/v/'+gen,c.path));assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);if(c.id!=='satnav-field-compass')assert.deepEqual(c,old.cartridges.find(x=>x.id===c.id));}
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>#satnav-compact[hidden]{display:none}#satnav-toggle{position:fixed;bottom:8px;left:8px;min-height:44px}#satnav-compact{position:fixed;top:60px;left:8px;width:172px}#satnav-compact button{min-height:44px}</style><button id="satnav-toggle" aria-expanded="false">SATNAV</button><section id="satnav-compact" hidden><button id="satnav-from">FROM</button><select id="satnav-walk-mode"><option value="direct">Direct</option></select><button id="satnav-walk-stop">Stop</button><div id="satnav-field-tools"></div></section><script>const panel=document.querySelector('#satnav-compact'),toggle=document.querySelector('#satnav-toggle');window.fix={latitude:51.5,longitude:-0.1,accuracyM:3,timestampMs:Date.now()};window.tracking=true;panel.satnavSurvey={getFix:()=>window.fix,isTracking:()=>window.tracking};panel.satnavOrientationTarget=[-0.09,51.5];toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden))};window.DeviceOrientationEvent=class{static async requestPermission(){return window.permission||'granted'}};window.emitHeading=(heading,accuracy=3)=>{window.fix.timestampMs=Date.now();const e=new Event('deviceorientation');for(const [k,v] of Object.entries({beta:0,gamma:0,webkitCompassHeading:heading,webkitCompassAccuracy:accuracy}))Object.defineProperty(e,k,{value:v});window.dispatchEvent(e)};</script><script src="/${mod}"></script>`;
const server=createServer(async(req,res)=>{try{if(req.url==='/atlas/v/test/'){res.setHeader('Content-Type','text/html');res.end(html);return;}const p=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);if(!p.startsWith(root+'/'))throw Error('path');res.setHeader('Content-Type',extname(p)==='.mjs'||extname(p)==='.js'?'text/javascript':'application/octet-stream');res.end(await readFile(p));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await (process.env.CC001_BROWSER==='webkit'?webkit:chromium).launch({headless:true});
try{
 for(const viewport of [{width:393,height:852},{width:852,height:393},{width:320,height:568}]){
  const page=await browser.newPage({viewport,hasTouch:true});const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+server.address().port+'/atlas/v/test/');
  await page.locator('#satnav-toggle').click();await page.locator('#field-compass-toggle').waitFor();
  assert.equal(await page.locator('#orient17a-direction').isVisible(),false);
  await page.locator('#cc001-route-select').click();assert.equal(await page.locator('#satnav-from').evaluate(e=>e===document.activeElement),true);
  await page.locator('#field-compass-toggle').click();await page.locator('#orient17a-direction').waitFor();
  assert.equal(await page.locator('#satnav-compact').isVisible(),false);
  assert.equal(await page.locator('#orient17a-arrow').getAttribute('hidden'),'');
  await page.waitForTimeout(100);await page.evaluate(()=>emitHeading(20));
  await page.waitForFunction(()=>!document.querySelector('#orient17a-arrow').hasAttribute('hidden'));
  let box=await page.locator('#orient17a-direction').boundingBox();assert(box.width<=153&&box.x>=viewport.width/2&&box.y>=0&&box.y+box.height<=viewport.height);
  const angle=await page.locator('#orient17a-arrow').getAttribute('transform');assert(angle.startsWith('rotate('));
  await page.waitForTimeout(150);await page.evaluate(()=>emitHeading(35));await page.waitForFunction(a=>document.querySelector('#orient17a-arrow').getAttribute('transform')!==a,angle);
  await page.evaluate(()=>emitHeading(35,99));await page.waitForFunction(()=>document.querySelector('#orient17a-arrow').hasAttribute('hidden'));
  await page.locator('#cc001-compass-close').click();assert.equal(await page.locator('#orient17a-direction').isVisible(),false);
  await page.locator('#satnav-toggle').click();await page.evaluate(()=>window.permission='denied');await page.locator('#field-compass-toggle').click();await page.waitForFunction(()=>document.querySelector('#orient17a-reason').textContent.includes('denied'));assert.equal(await page.locator('#orient17a-arrow').getAttribute('hidden'),'');
  assert.deepEqual(errors,[]);await page.close();console.log('PASS '+JSON.stringify(viewport)+' selector, heading, compact bounds, invalid heading, denial, close');
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
