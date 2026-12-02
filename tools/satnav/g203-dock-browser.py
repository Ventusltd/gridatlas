"""G203 real-map dock comparison; semantic native-control and menu adoption checks."""
import os
import re
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
READY=run_path(str(ROOT/'tools/satnav/convergence-browser.py'))['READY']
BASE=os.getenv('G203_TEST_ORIGIN','http://127.0.0.1:8873')
CANDIDATE=os.getenv('G203_CANDIDATE_ROUTE')
SELECTORS=['#satnav-toggle','#gridatlas-mobile-tray>button:nth-child(2)',
           '#gridatlas-mobile-tray>button:nth-child(3)','#gridatlas-dash-toggle']
VIEWS=[(320,568),(393,852),(852,393),(1440,900),(2560,1440)]
GEOMETRY="""selectors=>selectors.map(s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();
return {x:r.x,y:r.y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})"""
def open_map(page,route):
    page.goto(BASE+route,wait_until='domcontentloaded',timeout=90000)
    page.wait_for_function(READY,timeout=120000)
    for s in SELECTORS:
        page.locator(s).wait_for(state='visible',timeout=30000)
def row_ok(rects,w,h):
    return all(r['w']>=44 and r['h']>=44 and r['x']>=0 and r['y']>=0 and
               r['x']+r['w']<=w+1 and r['y']+r['h']<=h+1 and r['hit'] for r in rects) and (
               max(r['y'] for r in rects)-min(r['y'] for r in rects)<=1 and
               all(a['x']+a['w']<=b['x']+1 for a,b in zip(rects,rects[1:])) and rects[0]['x']<w/2)
def run(browser,name,w,h):
    with browser.new_context(viewport={'width':w,'height':h},has_touch=w<900) as ctx:
        page=ctx.new_page()
        for generation in ['202612020056','202612020205']:
            open_map(page,'/atlas/v/'+generation+'/')
            print(name,w,h,generation,'baseline',page.evaluate(GEOMETRY,SELECTORS),flush=True)
        assert CANDIDATE, 'A composed candidate route is mandatory'
        open_map(page,CANDIDATE)
        page.wait_for_function("()=>document.documentElement.hasAttribute('data-g203-compact-dock')")
        page.wait_for_function("""selectors=>{const a=selectors.map(s=>document.querySelector(s).getBoundingClientRect());return a.every(r=>r.height>=44)&&Math.max(...a.map(r=>r.y))-Math.min(...a.map(r=>r.y))<=1}""",arg=SELECTORS)
        rects=page.evaluate(GEOMETRY,SELECTORS)
        print(name,w,h,'candidate rectangles',rects,flush=True)
        assert row_ok(rects,w,h), rects
        toggle=page.locator('#satnav-toggle')
        initial=toggle.get_attribute('aria-expanded')
        toggle.click()
        assert toggle.get_attribute('aria-expanded')!=initial
        toggle.click()
        assert toggle.get_attribute('aria-expanded')==initial
        # Menu adoption deliberately moves Scope/Clear out of the tray.
        # Diagnose every native node, including hidden ones, before asserting.
        inventory=page.evaluate("""()=>[...document.querySelectorAll('#gridatlas-mobile-tray button, #gridatlas-menu-bar button')].map(b=>({text:b.textContent.trim(),id:b.id,parent:b.parentElement.id,hidden:b.hidden,visible:!!b.getClientRects().length,pressed:b.getAttribute('aria-pressed')}))""")
        print(name,w,h,'native control inventory',inventory,flush=True)
        assert page.locator('#gridatlas-menu-bar').count()==1
        tray=page.locator('#gridatlas-mobile-tray')
        tools=tray.locator('button').filter(has_text=re.compile(r'^Tools\\s*[▸▾]        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        grid=tray.locator('button').filter(has_text=re.compile(r'^⚡\\s*Grid        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        subs=tray.locator('button').filter(has_text=re.compile(r'^◉\\s*Subs        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        assert tools.count()==grid.count()==subs.count()==1, inventory
        assert tray.locator('button').count()==3, inventory
        assert tools.is_hidden(), 'Tools are replaced by the native menu bar'
        assert grid.is_visible() and subs.is_visible()
        assert page.locator(SELECTORS[1]).inner_text()==grid.inner_text()
        assert page.locator(SELECTORS[2]).inner_text()==subs.inner_text()
        # Exercise original native checkbox handlers, not cosmetic labels.
        def boxes(ids):
            return page.evaluate("""ids=>Object.fromEntries(ids.map(id=>{const b=document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]');return [id,b?b.checked:null]}))""",ids)
        for chip,ids in [(grid,['400','275','220','132','66']),(subs,['subs'])]:
            initial_boxes=boxes(ids)
            assert any(v is not None for v in initial_boxes.values()), initial_boxes
            expected=any(v is False for v in initial_boxes.values())
            ukpn_before=boxes(['ukpn_secondary'])
            chip.click()
            page.wait_for_function("""([ids,expected])=>ids.every(id=>{const b=document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]');return !b||b.checked===expected})""",arg=[ids,expected])
            assert chip.get_attribute('aria-pressed')==str(expected).lower()
            assert boxes(['ukpn_secondary'])==ukpn_before, 'GRID/SUBS must not toggle UKPN'
            for layer,checked in initial_boxes.items():
                if checked is not None and boxes([layer])[layer]!=checked:
                    page.evaluate("""id=>document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]').click()""",layer)
            assert boxes(ids)==initial_boxes
        layers=page.locator('#gridatlas-dash-toggle')
        collapsed=page.evaluate("()=>window.__GRIDATLAS_DASH__.collapsed")
        layers.click()
        assert page.evaluate("()=>window.__GRIDATLAS_DASH__.collapsed")!=collapsed
        layers.click()
        assert page.evaluate("()=>window.__GRIDATLAS_DASH__.collapsed")==collapsed
        # Verify relocated native actions actually remain reachable and interactive.
        menu=page.locator('#gridatlas-menu-bar .gm-title').filter(has_text=re.compile(r'^Scope        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        assert menu.count()==1
        menu.click()
        scope=page.locator('#gridatlas-menu-bar button').filter(has_text=re.compile(r'^◎\\s*Scope        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        clear=page.locator('#gridatlas-menu-bar button').filter(has_text=re.compile(r'^✕\\s*Clear        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
        assert scope.count()==clear.count()==1 and scope.is_visible() and clear.is_visible(), inventory
        armed=scope.get_attribute('aria-pressed')
        scope.click()
        assert scope.get_attribute('aria-pressed')!=armed
        if menu.get_attribute('aria-expanded')!='true': menu.click()
        scope.click()
        assert scope.get_attribute('aria-pressed')==armed
        if menu.get_attribute('aria-expanded')!='true': menu.click()
        clear.click()
        print(name,w,h,'native Grid/Subs/Layers/Scope/Clear handlers exercised',flush=True)
        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, hit targets and native SatNav handler PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
