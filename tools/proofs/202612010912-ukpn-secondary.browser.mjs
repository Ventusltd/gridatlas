import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium,webkit} from 'playwright';
import {createPreviewServer} from '../journey/serve.mjs';

const engine=process.env.UKPN_BROWSER==='webkit'?'webkit':'chromium';
const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']}: {})});
const server=await createPreviewServer();
const out='work/ukpn-'+engine;
fs.mkdirSync(out,{recursive:true});
const receipts=[];
const archive='/ukpn-secondary-site-transformers.zip';
try {
  for(const viewport of [{width:393,height:852},{width:852,height:393}]){
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const page=await context.newPage();
    let downloads=0, bytes=0;
    page.on('request',r=>{if(new URL(r.url()).pathname.endsWith(archive)) downloads++;});
    page.on('response',r=>{if(new URL(r.url()).pathname.endsWith(archive)) bytes=Number(r.headers()['content-length'])||0;});
    const began=Date.now();
    await page.goto('http://127.0.0.1:'+server.address().port+'/atlas/v/202612010912/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary')&&document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]')&&document.querySelector('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]'),null,{timeout:120000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getSource('src-400')&&window.__GRIDATLAS_V9_MAP__.isSourceLoaded('src-400'),null,{timeout:120000});
    const startupMs=Date.now()-began;
    const normal=page.locator('#scada-ui-container input[data-layer-id="ukpn_secondary"]');
    const full=page.locator('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]');
    assert.equal(await normal.isChecked(),false);
    assert.equal(await full.isChecked(),false);
    assert.equal(downloads,0,'secondary data must not be fetched at startup');
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayer('l-ukpn_secondary').minzoom),14);
    const activated=Date.now();
    await normal.evaluate(el=>el.click());
    assert.equal(await full.isChecked(),true,'native mirrored control');
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data?.features?.length===54558,null,{timeout:120000});
    const hydrationMs=Date.now()-activated;
    assert.equal(downloads,1);
    await page.evaluate(()=>{
      const map=window.__GRIDATLAS_V9_MAP__;
      const first=map.getSource('src-ukpn_secondary').serialize().data.features[0];
      map.jumpTo({center:first.geometry.coordinates,zoom:16});
    });
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length>0,null,{timeout:60000});
    await page.evaluate(()=>window.enterFullscreen());
    await page.waitForFunction(()=>document.body.classList.contains('fs-active'));
    await page.evaluate(()=>document.getElementById('fs-curtain-tab').click());
    await full.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),false);
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayoutProperty('l-ukpn_secondary','visibility')),'none');
    await full.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),true);
    assert.equal(downloads,1,'repeat activation must not reacquire archive');
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayoutProperty('l-ukpn_secondary','visibility')),'visible');
    await page.screenshot({path:out+'/'+viewport.width+'.png'});
    receipts.push({viewport,startupMs,hydrationMs,downloads,archiveContentLength:bytes,rendered:true,mirroredControls:true,physicalSafari:false});
    await context.close();
  }
  console.log('UKPN browser PASS '+JSON.stringify(receipts));
} finally {
  fs.writeFileSync(out+'/receipt.json',JSON.stringify(receipts,null,2));
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
