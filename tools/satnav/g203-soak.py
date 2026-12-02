"""Matched 30-minute candidate soak; simulated GPS, actual application, no auto-reload.
Reports page JS heap where exposed; does not measure GPU, worker or device process RAM."""
import os,time,json
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
ready=run_path(str(root/'convergence-browser.py'))['READY']
gps=run_path(str(root/'compact-browser.py'))['GPS_SPY']
name=os.environ['G203_BROWSER'];enabled=os.environ['G203_UKPN']=='on'
site='http://127.0.0.1:8873/atlas/v/202612020930/'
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
    page.locator('#satnav-toggle').click()
    page.locator('#satnav-walk-start').click()
    page.evaluate("window.__lineGpsTest.emit([0.1,51.5001],4)")
    page.locator('#satnav-toggle').click()
    if enabled:
        page.wait_for_function("()=>window.__GRIDATLAS_UKPN_DATA__.viewportQueries>0",timeout=120000)
    start=time.monotonic();cycle=0;max_heap=0;baseline_nav=len(nav)
    while time.monotonic()-start<1800:
        page.evaluate("""i=>{const m=window.__GRIDATLAS_V9_MAP__;window.__lineGpsTest.emit([0.1,51.5001+(i%15)*.0001],4);m.jumpTo({center:[0.1+(i%4)*.015,51.5],zoom:12+(i%3)});const t=document.querySelector('#satnav-toggle');t.click();t.click();}""",cycle)
        if cycle%4==0:
            page.evaluate("""()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id="11kv"]');if(b)b.click();}""")
        sample=page.evaluate("""()=>({heap:performance.memory?.usedJSHeapSize??null,gps:window.__lineGpsTest.records,gl:window.__g203Soak,ukpn:window.__GRIDATLAS_UKPN_DATA__,tracking:document.querySelector('#satnav-compact').satnavSurvey.isTracking(),route:location.pathname})""")
        if sample['heap'] is not None:max_heap=max(max_heap,sample['heap'])
        print(json.dumps({'cycle':cycle,'elapsed':round(time.monotonic()-start),'sample':sample}),flush=True)
        assert not crashes and len(nav)==baseline_nav,(crashes,nav)
        assert sample['tracking'] and len(sample['gps']['starts'])==1 and not sample['gps']['stops'],sample
        assert not sample['gl']['losses'],sample
        assert not errors,errors
        if not enabled:assert sample['ukpn']['mapRequests']==0,sample
        cycle+=1
        page.wait_for_timeout(30000)
    assert time.monotonic()-start>=1800
    print(json.dumps({'elapsed':time.monotonic()-start,'cycles':cycle,'max_page_js_heap_bytes':max_heap or None,'crashes':crashes,'pageerrors':errors,'ukpn':enabled,'browser':name}),flush=True)
    ctx.close();browser.close()
