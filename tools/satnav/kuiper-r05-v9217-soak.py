"""KUIPER-R05: matched 30-minute V9.218 candidate soak; simulated GPS, actual application, no auto-reload.
Reports page JS heap where exposed; does not measure GPU, worker or device process RAM."""
import os,time,json
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
ready=run_path(str(root/'convergence-browser.py'))['READY']
gps=run_path(str(root/'compact-browser.py'))['GPS_SPY']
name=os.environ['G203_BROWSER'];enabled=os.environ['G203_UKPN']=='on'
generation=os.environ.get('R05_GENERATION','202612040409')
site=f'http://127.0.0.1:8873/atlas/v/{generation}/'
# A short smoke run cannot be reported as a prolonged stability pass.
duration=int(os.environ.get('R05_DURATION_SECONDS','1800'))
assert 30<=duration<=7200, '30–7200 seconds required'
interval=5 if duration<1800 else 30
mode='prolonged' if duration>=1800 else 'smoke'
with sync_playwright() as p:
    opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
    browser=getattr(p,name).launch(**opts)
    ctx=browser.new_context(viewport={'width':393,'height':852},has_touch=True,is_mobile=True)
    ctx.add_init_script(gps)
    ctx.add_init_script("""window.__g203Soak={losses:0,restores:0};document.addEventListener('webglcontextlost',()=>window.__g203Soak.losses++,true);document.addEventListener('webglcontextrestored',()=>window.__g203Soak.restores++,true)""")
    page=ctx.new_page();crashes=[];errors=[];nav=[]
    page.on('crash',lambda:crashes.append('crash'))
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('framenavigated',lambda f:nav.append(f.url) if f==page.main_frame else None)
    page.goto(site,wait_until='domcontentloaded',timeout=90000)
    page.wait_for_function(ready,timeout=120000)
    page.evaluate("""on=>{const s=document.querySelector('#satnav-compact').satnavSurvey,m=s.getMap();m.jumpTo({center:[0.1,51.5],zoom:13});s.replacePlan([[0.1,51.5],[0.1,51.505]]);const box=document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]');if(box.checked!==on)box.click();}""",enabled)
    if not page.locator('#satnav-compact').is_visible(): page.locator('#satnav-toggle').click()
    page.locator('#satnav-walk-mode').select_option('direct')
    page.locator('#satnav-walk-start').click()
    page.evaluate("window.__lineGpsTest.emit([0.1,51.5001],4)")
    page.locator('#satnav-toggle').click()
    if enabled:
        page.wait_for_function("()=>window.__GRIDATLAS_UKPN_DATA__.viewportQueries>0",timeout=120000)
    page.evaluate("""()=>{window.__r05Map=window.__GRIDATLAS_V9_MAP__;window.__r05Plan=JSON.stringify(document.querySelector('#satnav-compact').satnavSurvey.getEndpoints());}""")
    start=time.monotonic();cycle=0;max_heap=0;baseline_nav=len(nav)
    assert baseline_nav>=1 and page.url.endswith(f'/atlas/v/{generation}/'),nav
    # Counts are observational: renderer resources may legitimately load lazily.
    # Do not assert a fixed heap ceiling without calibrated device evidence.
    max_sources=0;max_layers=0;max_canvases=0
    while time.monotonic()-start<duration:
        page.evaluate("""i=>{const m=window.__GRIDATLAS_V9_MAP__;window.__lineGpsTest.emit([0.1,51.5001+(i%15)*.0001],4);m.jumpTo({center:[0.1+(i%4)*.015,51.5],zoom:12+(i%3)});const t=document.querySelector('#satnav-toggle');t.click();t.click();}""",cycle)
        if cycle%4==0:
            page.evaluate("""()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id="11kv"]');if(b)b.click();}""")
        sample=page.evaluate("""()=>({heap:performance.memory?.usedJSHeapSize??null,gps:window.__lineGpsTest.records,gl:window.__g203Soak,ukpn:window.__GRIDATLAS_UKPN_DATA__,tracking:document.querySelector('#satnav-compact').satnavSurvey.isTracking(),route:location.pathname,mapSame:window.__GRIDATLAS_V9_MAP__===window.__r05Map,planSame:JSON.stringify(document.querySelector('#satnav-compact').satnavSurvey.getEndpoints())===window.__r05Plan,sources:Object.keys(window.__r05Map.getStyle().sources).length,layers:window.__r05Map.getStyle().layers.length,canvases:document.querySelectorAll('#map canvas.maplibregl-canvas').length})""")
        if sample['heap'] is not None:max_heap=max(max_heap,sample['heap'])
        max_sources=max(max_sources,sample['sources'])
        max_layers=max(max_layers,sample['layers'])
        max_canvases=max(max_canvases,sample['canvases'])
        print(json.dumps({'cycle':cycle,'elapsed':round(time.monotonic()-start),'sample':sample}),flush=True)
        assert not crashes and len(nav)==baseline_nav,(crashes,nav)
        assert sample['mapSame'] and sample['planSame'] and sample['canvases']==1,sample
        assert sample['tracking'] and len(sample['gps']['starts'])==1 and not sample['gps']['stops'],sample
        assert not sample['gl']['losses'],sample
        assert not errors,errors
        if not enabled:assert sample['ukpn']['mapRequests']==0,sample
        cycle+=1
        # Keep synthetic boundary observations fresh during the wait.
        until=min(start+duration,time.monotonic()+interval)
        while time.monotonic()<until:
            page.wait_for_timeout(min(1,max(0,until-time.monotonic()))*1000)
            page.evaluate("i=>window.__lineGpsTest.emit([0.1,51.5001+(i%15)*.0001],4)",cycle-1)
    assert not crashes and not errors and len(nav)==baseline_nav,(crashes,errors,nav)
    assert page.evaluate("()=>window.__g203Soak.losses===0 && window.__GRIDATLAS_V9_MAP__===window.__r05Map && document.querySelector('#satnav-compact').satnavSurvey.isTracking() && JSON.stringify(document.querySelector('#satnav-compact').satnavSurvey.getEndpoints())===window.__r05Plan")
    assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[]}
    assert time.monotonic()-start>=duration
    print(json.dumps({'elapsed':time.monotonic()-start,'cycles':cycle,'max_page_js_heap_bytes':max_heap or None,'crashes':crashes,'pageerrors':errors,'ukpn':enabled,'browser':name,'test_mode':mode,'generation':generation,'max_sources':max_sources,'max_layers':max_layers,'max_map_canvases':max_canvases}),flush=True)
    ctx.close();browser.close()
