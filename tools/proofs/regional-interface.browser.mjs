import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium,webkit} from 'playwright';
import {createPreviewServer} from '../journey/serve.mjs';

const engine=process.env.UKPN_BROWSER==='webkit'?'webkit':'chromium';
const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']}: {})});
const server=await createPreviewServer();
const out='work/regional-interface-'+engine;
fs.mkdirSync(out,{recursive:true});
const receipts=[];
const archive='/grid_ukpn_secondary.parquet';
const transformer='/ukpn_transformers.parquet';
const oldArchive='/ukpn-secondary-site-transformers.zip';
try {
  for(const viewport of [{width:393,height:852},{width:852,height:393},{width:1280,height:900}]){
    const context=await browser.newContext({viewport,isMobile:viewport.width<1000,hasTouch:viewport.width<1000,reducedMotion:'reduce'});
    const page=await context.newPage();
    const base='http://127.0.0.1:'+server.address().port;
    const diagnostics=[];
    let stage='V9.197 baseline';
    page.on('pageerror',error=>diagnostics.push({stage,event:'pageerror',message:error.message}));
    page.on('console',message=>{if(message.type()==='error')diagnostics.push({stage,event:'console',message:message.text()});});
    page.on('requestfailed',request=>diagnostics.push({stage,event:'requestfailed',url:request.url(),message:request.failure()?.errorText}));
    const capture=async(label)=>{
      const state=await page.evaluate(()=>({url:location.href,generation:window.__GRIDATLAS_ATLAS__?.generation,router:document.body?.dataset.gridatlasRouter,loader:document.querySelector('#gridatlas-loader')?.textContent,menus:[...document.querySelectorAll('#gridatlas-menu-bar .gm-panel')].map(n=>n.id),controls:[...document.querySelectorAll('#scada-ui-container input[data-layer-id]')].map(n=>({id:n.dataset.layerId,disabled:n.disabled,checked:n.checked})),ukpnLayer:!!window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary'),zoomHints:document.querySelectorAll('[data-ukpn-zoom-hint]').length}));
      fs.writeFileSync(out+'/'+viewport.width+'-'+label+'.json',JSON.stringify({stage,state,diagnostics},null,2));
      await page.screenshot({path:out+'/'+viewport.width+'-'+label+'.png',timeout:15000});
    };
    try {
    const readMenu=()=>page.evaluate(()=>({menus:[...document.querySelectorAll('#gridatlas-menu-bar .gm-panel')].map(n=>n.id),controls:[...document.querySelectorAll('#scada-ui-container input[data-layer-id]')].filter(n=>n.dataset.layerId!=='ukpn_secondary').map(n=>[n.dataset.layerId,n.disabled]),search:!!document.querySelector('#search-input')}));

    // Compare the working release and candidate by real menu interactions, not
    // merely by the presence of hidden panels. Platform boundaries are labelled.
    const verifyFileAndMenus=async()=>{
      const titles=page.locator('#gridatlas-menu-bar .gm-title');
      const names=await titles.allTextContents();
      assert.deepEqual(names,['File','Edit','View','Scope','Grid','About']);
      const open=async(name)=>{
        const title=page.getByRole('button',{name,exact:true}).and(titles);
        assert.equal(await title.count(),1);
        if(await title.getAttribute('aria-expanded')!=='true')await title.click();
        const panelId=await title.getAttribute('aria-controls');
        const panel=page.locator('#'+panelId);
        assert.equal(await title.getAttribute('aria-expanded'),'true');
        assert.equal(await panel.isVisible(),true);
        assert.equal(await panel.getAttribute('aria-labelledby'),await title.getAttribute('id'));
        assert.equal(await page.locator('#gridatlas-menu-bar .gm-panel:not([hidden])').count(),1);
        const bounds=await panel.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,vw:innerWidth,vh:innerHeight};
        });
        assert.ok(bounds.width>0&&bounds.height>0&&bounds.x>=-1&&bounds.y>=-1&&bounds.right<=bounds.vw+1&&bounds.bottom<=bounds.vh+1, name+' panel outside viewport '+JSON.stringify(bounds));
        return {title,panel};
      };
      const closed=async(title,panel)=>{
        assert.equal(await title.getAttribute('aria-expanded'),'false');
        assert.equal(await panel.isVisible(),false);
      };
      for(const name of names){
        const {title,panel}=await open(name);
        await title.click();
        await closed(title,panel);
        await open(name);
        await title.focus();
        await page.keyboard.press('Escape');
        await closed(title,panel);
      }
      const ids=['gridatlas-export-print','gridatlas-export-pdf','gridatlas-export-image','gridatlas-teleprint-pdf','gridatlas-teleprint-source'];
      for(const id of ids)await page.locator('#'+id).waitFor({state:'attached',timeout:60000});
      const {panel}=await open('File');
      const controls=await panel.evaluate((el,ids)=>[...el.querySelectorAll('button')].filter(b=>ids.includes(b.id)).map(b=>({id:b.id,label:b.textContent.trim(),disabled:b.disabled})),ids);
      assert.equal(controls.length,ids.length);
      assert.ok(controls.every(c=>c.label&&!c.disabled));
      // The OS print dialog is the mocked boundary; production click handler,
      // capture preparation and afterprint cleanup remain active.
      await page.evaluate(()=>{
        window.__regionalPrintCalls=0;
        window.print=()=>{window.__regionalPrintCalls++;window.dispatchEvent(new Event('afterprint'));};
      });
      await panel.locator('#gridatlas-export-print').click();
      await page.waitForFunction(()=>window.__regionalPrintCalls===1,null,{timeout:30000});
      assert.equal(await page.evaluate(()=>document.body.classList.contains('gridatlas-print-raster')),false);
      // Menu actions close via a zero-delay document listener. Wait for that
      // transition, rather than opening against the outgoing panel.
      const fileTitle=page.getByRole('button',{name:'File',exact:true}).and(titles);
      const waitFileClosed=()=>page.waitForFunction(()=>[...document.querySelectorAll('#gridatlas-menu-bar .gm-title')].find(el=>el.textContent==='File')?.getAttribute('aria-expanded')==='false');
      await waitFileClosed();
      // Let speculative source collection finish before checking the shared
      // status element. Its asynchronous receipt must not overwrite PDF status.
      await page.waitForFunction(()=>document.querySelector('#gridatlas-teleprint-status')?.textContent.startsWith('Source ready'),null,{timeout:120000});
      // Override the property on Navigator itself, not a potentially ephemeral
      // native MediaDevices wrapper. Preserve the boundary on both engines.
      await page.evaluate(()=>{
        window.__regionalCaptureCalls=0;
        const deny=async()=>{window.__regionalCaptureCalls++;throw new DOMException('Permission denied','NotAllowedError');};
        Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getDisplayMedia:deny}});
        if(navigator.mediaDevices.getDisplayMedia!==deny)throw new Error('capture boundary installation failed');
      });
      await open('File');
      await page.locator('#gridatlas-teleprint-pdf').click();
      await page.waitForFunction(()=>window.__regionalCaptureCalls===1&&document.querySelector('#gridatlas-teleprint-status')?.textContent.includes('Screen capture was not allowed'),null,{timeout:30000});
      assert.equal(await page.evaluate(()=>window.__regionalCaptureCalls),1);
      await waitFileClosed();
      assert.equal(await fileTitle.getAttribute('aria-expanded'),'false');
      // Real source delivery: compare downloaded bytes to the app's own panel.
      await open('File');
      const downloadWait=page.waitForEvent('download',{timeout:120000});
      await page.locator('#gridatlas-teleprint-source').click();
      const download=await downloadWait;
      const source=fs.readFileSync(await download.path(),'utf8');
      assert.match(download.suggestedFilename(),/\.txt$/i);
      assert.ok(source.length>10000,'source delivery unexpectedly small');
      const copy=page.locator('[data-teleprint="copy"]');
      await copy.waitFor({state:'visible',timeout:30000});
      const sourceBox=copy.locator('../..');
      assert.equal(await sourceBox.locator('textarea').inputValue(),source.replace(/\r\n?/g,'\n'));
      await sourceBox.getByRole('button',{name:'Close',exact:true}).click();
      return {names,controls,printBoundary:'mocked window.print',pdfBoundary:'mocked permission denial',sourceBytes:Buffer.byteLength(source),sourceDelivery:'real download equals panel'};
    };
    await page.goto(base+'/atlas/v/202611222343/',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>document.querySelectorAll('#gridatlas-menu-bar .gm-panel').length===6 && document.querySelector('#scada-ui-container input[data-layer-id="11kv"]'),null,{timeout:120000});
    const baseline=await readMenu();
    const baselineFile=await verifyFileAndMenus();
    await capture('v9197');
    stage='V9.198 historical comparison';
    await page.goto(base+'/atlas/v/202612010912/',{waitUntil:'domcontentloaded',timeout:90000});
    // V9.198 is the known defective comparator, not the interface oracle.
    // Require its genuine native layer/control readiness (the inherited UKPN test),
    // then record the actual menu state even when it differs from V9.197.
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary')&&document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]')&&document.querySelector('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]'),null,{timeout:120000});
    await capture('v9198');
    const historicalMenu=await readMenu();
    stage='corrected candidate';
    let downloads=0, bytes=0, detailDownloads=0, zipDownloads=0;
    page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.endsWith(archive)) downloads++;if(p.endsWith(transformer))detailDownloads++;if(p.endsWith(oldArchive))zipDownloads++;});
    const cdp=engine==='chromium'?await context.newCDPSession(page):null;
    const memory=async()=>cdp?await cdp.send('Runtime.getHeapUsage'):null;
    page.on('response',r=>{if(new URL(r.url()).pathname.endsWith(archive)) bytes=Number(r.headers()['content-length'])||0;});
    const began=Date.now();
    await page.goto('http://127.0.0.1:'+server.address().port+ (process.env.UKPN_TEST_ROUTE || '/atlas/v/regional-interface-ci/'),{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary')&&document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]')&&document.querySelector('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]'),null,{timeout:120000});
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getSource('src-400')&&window.__GRIDATLAS_V9_MAP__.isSourceLoaded('src-400'),null,{timeout:120000});
    await page.waitForFunction(()=>document.querySelectorAll('#gridatlas-menu-bar .gm-panel').length===6,null,{timeout:120000});
    const candidateMenu=await readMenu();
    await capture('candidate-initial');
    assert.deepEqual(candidateMenu,baseline,'existing native controls and menus differ from V9.197');
    const candidateFile=await verifyFileAndMenus();
    assert.deepEqual(candidateFile.controls,baselineFile.controls,'File control identities, order or labels changed');
    assert.equal(await page.locator('[data-ukpn-zoom-hint]').count(),0);
    const startupMs=Date.now()-began;
    const heapStartup=await memory();
    assert.equal(detailDownloads,0);assert.equal(zipDownloads,0);
    const normal=page.locator('#scada-ui-container input[data-layer-id="ukpn_secondary"]');
    const full=page.locator('#fs-curtain-keys input[data-layer-id="ukpn_secondary"]');
    assert.equal(await normal.isChecked(),false);
    assert.equal(await full.isChecked(),false);
    assert.equal(downloads,0,'secondary data must not be fetched at startup');
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayer('l-ukpn_secondary').minzoom),7);
    const zoomTo=zoom=>page.evaluate(z=>window.__GRIDATLAS_V9_MAP__.jumpTo({zoom:z}),zoom);
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayer('l-11kv').minzoom),7);
    assert.equal(await page.locator('#scada-ui-container input[data-layer-id="11kv"]').isDisabled(),false);
    await zoomTo(6.99);
    await normal.evaluate(el=>el.click());
    assert.equal(await full.isChecked(),true,'deferred mirrored control');
    assert.equal(await page.locator('[data-ukpn-zoom-hint]').count(),0);
    await page.waitForTimeout(350);
    assert.equal(downloads,0,'enabled below threshold must not fetch');
    await normal.evaluate(el=>el.click());
    await zoomTo(7);
    await page.waitForTimeout(350);
    assert.equal(downloads,0,'disabled layer must not fetch upon reaching threshold');
    await zoomTo(6.99);
    await full.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),true,'deferred fullscreen mirrored control');
    assert.equal(downloads,0);
    const activated=Date.now();
    await zoomTo(7);
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data?.features?.length===54558,null,{timeout:120000});
    const hydrationMs=Date.now()-activated;
    const historical=page.locator('#scada-ui-container input[data-layer-id="11kv"]');
    await historical.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),true);
    assert.equal(await historical.isChecked(),true);
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.getSource('src-11kv').serialize().data?.features?.length>0,null,{timeout:120000});
    assert.equal(await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.getLayoutProperty('l-11kv','visibility')),'visible');
    await historical.evaluate(el=>el.click());
    assert.equal(await normal.isChecked(),true);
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
    // Pick a genuinely clickable rendered feature, not a clipped or UI-covered
    // point from an arbitrary tile. Keep the real browser mouse and identity check.
    const click=await page.waitForFunction(()=>{
      const map=window.__GRIDATLAS_V9_MAP__, canvas=map.getCanvas();
      const rect=canvas.getBoundingClientRect();
      const candidates=map.queryRenderedFeatures({layers:['l-ukpn_secondary']});
      for(const f of candidates){
        const p=map.project(f.geometry.coordinates);
        const x=rect.left+p.x,y=rect.top+p.y;
        if(x<rect.left+8||x>rect.right-8||y<rect.top+8||y>rect.bottom-8||
           x<8||x>innerWidth-8||y<8||y>innerHeight-8)continue;
        if(document.elementFromPoint(x,y)!==canvas)continue;
        const hit=map.queryRenderedFeatures(p,{layers:['l-ukpn_secondary']})[0];
        if(hit?.properties?.name!==f.properties.name)continue;
        return {x,y,site:f.properties.name,rendered:candidates.length};
      }
      return false;
    },null,{timeout:60000}).then(handle=>handle.jsonValue());
    fs.writeFileSync(out+'/'+viewport.width+'-secondary-click.json',JSON.stringify(click,null,2));
    await page.mouse.click(click.x,click.y);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail][data-level="full"]'),null,{timeout:15000});
    const detail=page.locator('[data-ukpn-detail]');
    assert.equal(await detail.getAttribute('data-site'),click.site,'selected native feature identity');
    assert.match(await detail.innerText(),/Transformer count/);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail]')?.textContent.includes('ONAN rating'),null,{timeout:60000});
    assert.match(await detail.innerText(),/ONAN rating/);
    assert.equal(detailDownloads,1);assert.equal(zipDownloads,0);
    const heapDetails=await memory();
    assert.match(await detail.innerText(),/CC BY 4.0/);
    await zoomTo(15);
    await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail][data-level="summary"]'));
    assert.doesNotMatch(await detail.innerText(),/ONAN rating/);
    await zoomTo(6.99);
    await page.waitForFunction(()=>!document.querySelector('[data-ukpn-detail]'));
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length===0);
    assert.equal(downloads,1);
    await zoomTo(16);
    await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length>0);
    assert.equal(downloads,1,'zoom revisit must reuse validated native source');
    for(const z of [6,11,13,14,15,16,18,6,14,16,18,13,16]){
      await zoomTo(z);
      if(z<7)await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length===0);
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
    receipts.push({viewport,startupMs,hydrationMs,downloads,parquetContentLength:bytes,detailDownloads,zipDownloads,dataPlane,heapStartup,heapHydrated,heapDetails,heapAfterCycles,memoryScope:cdp?'Chromium page JS/V8 heap only; excludes complete worker/GPU/OS footprint':'Unavailable in WebKit',rendered:true,mirroredControls:true,transformerCard:true,zoomCycle:true,physicalSafari:false,baselineFile,candidateFile,baselineMenu:baseline,historicalMenu,candidateMenu});
    } catch(error) {
      console.error('REGIONAL ACCEPTANCE FAILURE '+JSON.stringify({stage,viewport,message:error.message}));
      await capture('failure').catch(captureError=>console.error('Failure capture: '+captureError.message));
      throw error;
    } finally {await context.close();}
  }
  console.log('UKPN browser PASS '+JSON.stringify(receipts));
} finally {
  fs.writeFileSync(out+'/receipt.json',JSON.stringify(receipts,null,2));
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
