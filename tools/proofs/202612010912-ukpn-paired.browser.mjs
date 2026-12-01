import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium,webkit} from 'playwright';
import {createPreviewServer} from '../journey/serve.mjs';

// Identical harness copied into the pinned ZIP worktree and run on the same
// runner as Parquet. Cold = fresh browser context; warm = reload of that
// context (cache eligible, not proof of a cache hit). No production writes.
const engine=process.env.UKPN_BROWSER==='webkit'?'webkit':'chromium';
const mode=process.env.UKPN_BENCH_MODE;
assert.ok(['zip','parquet'].includes(mode));
const output=process.env.UKPN_BENCH_OUTPUT;
assert.ok(output);
const server=await createPreviewServer();
const browser=await (engine==='webkit'?webkit:chromium).launch({headless:true,...(engine==='chromium'?{args:['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--ignore-gpu-blocklist']}: {})});
const rows=[];
const url='http://127.0.0.1:'+server.address().port+'/atlas/v/202612010912/';
try {
  for(const viewport of [{width:393,height:852},{width:852,height:393}]){
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    try {
      const page=await context.newPage();
      const cdp=engine==='chromium'?await context.newCDPSession(page):null;
      const memory=async()=>cdp?await cdp.send('Runtime.getHeapUsage'):null;
      let requests=[];
      page.on('request',req=>{
        const p=new URL(req.url()).pathname;
        if(/(?:ukpn-secondary-site-transformers\.zip|grid_ukpn_secondary\.parquet|ukpn_transformers\.parquet)$/.test(p))requests.push(p.split('/').at(-1));
      });
      for(const cache of ['cold-context','same-context-reload']){
        requests=[];
        const start=performance.now();
        if(cache==='cold-context')await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
        else await page.reload({waitUntil:'domcontentloaded',timeout:90000});
        await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__?.getLayer('l-ukpn_secondary')&&document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]')&&window.__GRIDATLAS_V9_MAP__.getSource('src-400')&&window.__GRIDATLAS_V9_MAP__.isSourceLoaded('src-400'),null,{timeout:120000});
        const startupMs=performance.now()-start;
        const heapStartup=await memory();
        assert.deepEqual(requests,[],'UKPN acquired before opt-in');
        await page.evaluate(()=>window.__GRIDATLAS_V9_MAP__.jumpTo({center:[-0.1276,51.5072],zoom:14}));
        const activated=performance.now();
        await page.locator('#scada-ui-container input[data-layer-id="ukpn_secondary"]').evaluate(el=>el.click());
        await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary')?.serialize().data?.features?.length===54558,null,{timeout:120000});
        const hydrationMs=performance.now()-activated;
        const heapHydrated=await memory();
        const expected=mode==='zip'?'ukpn-secondary-site-transformers.zip':'grid_ukpn_secondary.parquet';
        assert.deepEqual(requests,[expected]);
        const site=await page.evaluate(()=>{
          const map=window.__GRIDATLAS_V9_MAP__, f=map.getSource('src-ukpn_secondary').serialize().data.features[0];
          map.jumpTo({center:f.geometry.coordinates,zoom:16});
          return f.id;
        });
        await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length>0,null,{timeout:60000});
        const click=await page.evaluate(()=>{
          const map=window.__GRIDATLAS_V9_MAP__, f=map.queryRenderedFeatures({layers:['l-ukpn_secondary']})[0];
          const p=map.project(f.geometry.coordinates),r=map.getCanvas().getBoundingClientRect();
          return {x:r.left+p.x,y:r.top+p.y};
        });
        const selected=performance.now();
        await page.mouse.click(click.x,click.y);
        await page.waitForFunction(()=>document.querySelector('[data-ukpn-detail][data-level="full"]')?.textContent.includes('ONAN rating'),null,{timeout:60000});
        const detailsMs=performance.now()-selected;
        const selectedSite=await page.locator('[data-ukpn-detail]').getAttribute('data-site');
        const heapDetails=await memory();
        assert.deepEqual(requests,mode==='zip'?[expected]:[expected,'ukpn_transformers.parquet']);
        for(const zoom of [6,11,13,14,15,16,18,6,14,16,18,13,16]){
          await page.evaluate(z=>window.__GRIDATLAS_V9_MAP__.jumpTo({zoom:z}),zoom);
          if(zoom<14)await page.waitForFunction(()=>window.__GRIDATLAS_V9_MAP__.queryRenderedFeatures({layers:['l-ukpn_secondary']}).length===0);
        }
        assert.deepEqual(requests,mode==='zip'?[expected]:[expected,'ukpn_transformers.parquet']);
        const heapAfterCycles=await memory();
        const dataPlane=await page.evaluate(()=>window.__GRIDATLAS_UKPN_DATA__??null);
        rows.push({engine,mode,viewport,cache,site,selectedSite,startupMs,hydrationMs,detailsMs,heapStartup,heapHydrated,heapDetails,heapAfterCycles,dataPlane,requests:[...requests],mapPayloadBytes:mode==='zip'?2068796:870439,detailPayloadBytes:mode==='zip'?0:3930813,physicalSafari:false});
        console.log('UKPN PAIRED SAMPLE '+JSON.stringify(rows.at(-1)));
      }
    }finally{await context.close();}
  }
}finally{
  fs.writeFileSync(output,JSON.stringify(rows,null,2)+'\n');
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
assert.equal(rows.length,4);
