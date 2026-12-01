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
const archive='/grid_ukpn_secondary.parquet';
const transformer='/ukpn_transformers.parquet';
const oldArchive='/ukpn-secondary-site-transformers.zip';
try {
  for(const viewport of [{width:393,height:852},{width:852,height:393}]){
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const page=await context.newPage();
    let downloads=0, bytes=0, detailDownloads=0, zipDownloads=0;
    page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.endsWith(archive)) downloads++;if(p.endsWith(transformer))detailDownloads++;if(p.endsWith(oldArchive))zipDownloads++;});
    const cdp=engine==='chromium'?await context.newCDPSession(page):null;
    const memory=async()=>cdp?await cdp.send('Runtime.getHeapUsage'):null;
    page.on('response',r=>{if(new URL(r.url()).pathname.endsWith(archive)) bytes=Number(r.headers()['content-length'])||0;});
    const began=Date.now();
    await page.goto('http://127.0.0.1:'+server.address().port+'/atlas/v/202612010912/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary')&&document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]')&&document.querySelector('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]'),null,{timeout:120000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getSource('src-400')&&window.__GRIDATLAS_V9_MAP__.isSourceLoaded('src-400'),null,{timeout:120000});
    const startupMs=Date.now()-began;
    const heapStartup=await memory();
    assert.equal(detailDownloads,0);assert.equal(zipDownloads,0);
    const normal=page.locator('#scada-ui-container input[data-layer-id="ukpn_secondary"]');
    const full=page.locator('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]');
    assert.equal(await normal.isChecked(),false);
    assert.equal(await full.isChecked(),false);
    assert.equal(downloads,0,'secondary data must not be fetched at startup');
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayer('l-ukpn_secondary').minzoom),14);
    const zoomTo=zoom=>page.evaluate(z=>window.__GRIDATLAS_V9_MAP__.jumpTo({zoom:z}),zoom);
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayer('l-11kv').minzoom),13);
    assert.equal(await page.locator('#scada-ui-container input[data-layer-id="11kv"]').isDisabled(),true);
    await zoomTo(13.99);
    await normal.evaluate(el=>el.click());
    assert.equal(await full.isChecked(),true,'deferred mirrored control');
    await page.waitForFunction(()=>document.querySelector('#scada-ui-container [data-ukpn-zoom-hint]') && [...document.querySelectorAll('#scada-ui-container [data-ukpn-zoom-hint]')].some(x=>x.textContent.includes('Zoom in to view')));
    await page.waitForTimeout(350);
    assert.equal(downloads,0,'enabled below threshold must not fetch');
    await normal.evaluate(el=>el.click());
    await zoomTo(14);
    await page.waitForTimeout(350);
    assert.equal(downloads,0,'disabled layer must not fetch upon reaching threshold');
    await zoomTo(13.99);
    await full.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),true,'deferred fullscreen mirrored control');
    assert.equal(downloads,0);
    const activated=Date.now();
    await zoomTo(14);
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data?.features?.length===54558,null,{timeout:120000});
    const hydrationMs=Date.now()-activated;
    const heapHydrated=await memory();
    assert.equal(downloads,1);assert.equal(detailDownloads,0);assert.equal(zipDownloads,0);
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_UKPN_DATA__.sharedRuntime),true);
    await page.evaluate(()=>{
      const map=window.__GRIDATLAS_V9_MAP__;
      const first=map.getSource('src-ukpn_secondary').serialize().data.features[0];
      map.jumpTo({center:first.geometry.coordinates,zoom:16});
    });
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length>0,null,{timeout:60000});
    // Click a real rendered feature through the browser, not through a DOM toggle.
    const click=await page.evaluate(()=>{
      const map=window.__GRIDATLAS_V9_MAP__, f=map.queryRenderedFeatures({layers:['l-ukpn_secondary']})[0];
      const p=map.project(f.geometry.coordinates), rect=map.getCanvas().getBoundingClientRect();
      return {x:rect.left+p.x,y:rect.top+p.y};
    });
    await page.mouse.click(click.x,click.y);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail][data-level="full"]'),null,{timeout:15000});
    const detail=page.locator('[data-ukpn-detail]');
    assert.match(await detail.innerText(),/Transformer count/);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail]')?.textContent.includes('ONAN rating'),null,{timeout:60000});
    assert.match(await detail.innerText(),/ONAN rating/);
    assert.equal(detailDownloads,1);assert.equal(zipDownloads,0);
    const heapDetails=await memory();
    assert.match(await detail.innerText(),/CC BY 4.0/);
    await zoomTo(15);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail][data-level="summary"]'));
    assert.doesNotMatch(await detail.innerText(),/ONAN rating/);
    await zoomTo(13.99);
    await page.waitForFunction(()=>!document.querySelector('[data-ukpn-detail]'));
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length===0);
    assert.equal(downloads,1);
    await zoomTo(16);
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length>0);
    assert.equal(downloads,1,'zoom revisit must reuse validated native source');
    for(const z of [6,11,13,14,15,16,18,6,14,16,18,13,16]){
      await zoomTo(z);
      if(z<14)await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length===0);
      assert.equal(downloads,1,'zoom cycle must not reacquire archive');
    }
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
    assert.equal(detailDownloads,1);assert.equal(zipDownloads,0);
    const heapAfterCycles=await memory();
    const dataPlane=await page.evaluate(()=>window.__GRIDATLAS_UKPN_DATA__);
    receipts.push({viewport,startupMs,hydrationMs,downloads,parquetContentLength:bytes,detailDownloads,zipDownloads,dataPlane,heapStartup,heapHydrated,heapDetails,heapAfterCycles,memoryScope:cdp?'Chromium page JS/V8 heap only; excludes complete worker/GPU/OS footprint':'Unavailable in WebKit',rendered:true,mirroredControls:true,transformerCard:true,zoomCycle:true,physicalSafari:false});
    await context.close();
  }
  console.log('UKPN browser PASS '+JSON.stringify(receipts));
} finally {
  fs.writeFileSync(out+'/receipt.json',JSON.stringify(receipts,null,2));
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
