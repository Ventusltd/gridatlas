"""G203 real-map dock comparison; verify semantic controls, not tray child count."""
import os
import json
import re
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
READY=run_path(str(ROOT/'tools/satnav/convergence-browser.py'))['READY']
BASE=os.getenv('G203_TEST_ORIGIN','http://127.0.0.1:8873')
CANDIDATE=os.getenv('G203_CANDIDATE_ROUTE')
SELECTORS=['#satnav-toggle','#gridatlas-mobile-tray>button:text-matches("Grid$", "i")',
           '#gridatlas-mobile-tray>button:text-matches("Subs$", "i")','#gridatlas-dash-toggle']
VIEWS=[(320,568),(393,852),(852,393),(1440,900),(2560,1440)]
GEOMETRY="""()=>{const tray=[...document.querySelectorAll('#gridatlas-mobile-tray>button')];
const nodes=[document.getElementById('satnav-toggle'),tray.find(b=>/Grid$/i.test(b.textContent.trim())),tray.find(b=>/Subs$/i.test(b.textContent.trim())),document.getElementById('gridatlas-dash-toggle')];
return nodes.map(e=>{if(!e)return null;const r=e.getBoundingClientRect();return {label:e.textContent.trim(),x:r.x,y:r.y,w:r.width,h:r.height,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})}"""
INVENTORY="""()=>[...document.querySelectorAll('#gridatlas-mobile-tray>button,#gridatlas-menu-bar button,#btn-gridpoint')].map(b=>({id:b.id,label:b.textContent.trim(),parent:b.parentElement.id,hidden:b.hidden,pressed:b.getAttribute('aria-pressed'),expanded:b.getAttribute('aria-expanded'),disabled:b.disabled,rect:b.getBoundingClientRect().toJSON()}))"""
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
            print(name,w,h,generation,'baseline',page.evaluate(GEOMETRY),flush=True)
        assert CANDIDATE, 'A composed candidate route is mandatory'
        open_map(page,CANDIDATE)
        page.wait_for_function("()=>document.documentElement.hasAttribute('data-g203-compact-dock')")
        page.wait_for_function('()=>document.documentElement.classList.contains("gridatlas-menu-hosted")')
        page.wait_for_function('()=>{const a=('+GEOMETRY+')();return a.every(r=>r&&r.h>=44)&&Math.max(...a.map(r=>r.y))-Math.min(...a.map(r=>r.y))<=1}')
        rects=page.evaluate(GEOMETRY)
        print(name,w,h,'candidate geometry',json.dumps(rects),'native inventory',json.dumps(page.evaluate(INVENTORY)),flush=True)
        assert row_ok(rects,w,h), rects
        toggle=page.locator('#satnav-toggle')
        initial=toggle.get_attribute('aria-expanded')
        toggle.click()
        assert toggle.get_attribute('aria-expanded')!=initial
        toggle.click()
        assert toggle.get_attribute('aria-expanded')==initial
        # Scope and Clear are adopted into the native Scope menu. Tools is
        # retained but hidden by that same menu owner; do not remove it.
        tray=page.locator('#gridatlas-mobile-tray')
        for label in ('Grid','Subs'):
            chip=tray.locator('button').filter(has_text=re.compile(label+r'
        assert page.locator('#g203-native-dock #satnav-toggle').count()==1
        assert page.locator('#g203-native-dock #gridatlas-dash-toggle').count()==1
        print(name,w,h,'composed candidate geometry, semantic native control and opt-in UKPN checks PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
))
            assert chip.count()==1, (label,page.evaluate(INVENTORY))
            chip.wait_for(state='visible')
            page.wait_for_function('label=>[...document.querySelectorAll("#gridatlas-mobile-tray>button")].some(b=>b.textContent.trim().endsWith(label)&&!b.disabled)',arg=label)
            ids=['400','275','220','132','66'] if label=='Grid' else ['subs']
            boxes=page.locator('#scada-ui-container input[data-layer-id]').evaluate_all('(a,ids)=>a.filter(b=>ids.includes(b.dataset.layerId)).map(b=>({id:b.dataset.layerId,checked:b.checked}))',ids)
            assert sorted(b['id'] for b in boxes)==sorted(ids), boxes
            ukpn=page.locator('#scada-ui-container input[data-layer-id="ukpn_secondary"]')
            assert ukpn.count()==1 and not ukpn.is_checked()
            for _ in range(2):
                expected=chip.get_attribute('aria-pressed')!='true'
                chip.click()
                assert chip.get_attribute('aria-pressed')==str(expected).lower()
                actual=page.locator('#scada-ui-container input[data-layer-id]').evaluate_all('(a,ids)=>a.filter(b=>ids.includes(b.dataset.layerId)).map(b=>b.checked)',ids)
                assert len(actual)==len(ids) and all(v==expected for v in actual), actual
                assert not ukpn.is_checked(), 'GRID/SUBS must not enable UKPN'
        menu=page.locator('#gridatlas-menu-bar')
        tools=tray.locator('button').filter(has_text=re.compile(r'^Tools'))
        assert tools.count()==1, 'original Tools control missing'
        assert menu.locator('.gm-title').count()==6, 'replacement native menus missing'
        scope_title=menu.locator('.gm-title').filter(has_text=re.compile(r'^Scope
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
))
        scope_title.click()
        scope=menu.locator('button').filter(has_text=re.compile(r'◎ Scope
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
))
        clear=menu.locator('button').filter(has_text=re.compile(r'✕ Clear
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
))
        for control in (scope,clear,menu.locator('#btn-gridpoint')):
            assert control.count()==1
            control.wait_for(state='visible')
        initial_scope=scope.get_attribute('aria-pressed')
        scope.click()
        assert scope.get_attribute('aria-pressed')!=initial_scope
        if not scope.is_visible(): scope_title.click()
        scope.click()
        assert scope.get_attribute('aria-pressed')==initial_scope
        if not clear.is_visible(): scope_title.click()
        clear.click()
        layers=page.locator('#gridatlas-dash-toggle')
        state_js="""()=>({full:!!(document.fullscreenElement||document.webkitFullscreenElement||document.body.classList.contains('fs-active')||document.getElementById('map-container')?.classList.contains('is-fullscreen')),curtain:document.getElementById('fs-curtain')?.classList.contains('curtain-open'),collapsed:window.__GRIDATLAS_DASH__?.collapsed})"""
        before=page.evaluate(state_js)
        layers.click()
        after=page.evaluate(state_js)
        key='curtain' if before['full'] else 'collapsed'
        assert isinstance(before[key],bool) and after[key]!=before[key], (before,after)
        layers.click()
        assert page.evaluate(state_js)[key]==before[key]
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
