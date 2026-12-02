"""G203-01 real-map dock comparison; injected layout is not a published release."""
import os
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
        page.evaluate('selectors=>window.__g203Native=selectors.map(s=>document.querySelector(s))',SELECTORS)
        page.add_script_tag(path=str(ROOT/'atlas/modules/g203-compact-dock.js'))
        page.wait_for_function("""selectors=>{const a=selectors.map(s=>document.querySelector(s).getBoundingClientRect());
        return a.every(r=>r.height>=44)&&Math.max(...a.map(r=>r.y))-Math.min(...a.map(r=>r.y))<=1}""",arg=SELECTORS)
        assert row_ok(page.evaluate(GEOMETRY,SELECTORS),w,h)
        assert page.evaluate('selectors=>selectors.every((s,i)=>document.querySelector(s)===window.__g203Native[i])',SELECTORS)
        toggle=page.locator('#satnav-toggle')
        initial=toggle.get_attribute('aria-expanded')
        toggle.click()
        assert toggle.get_attribute('aria-expanded')!=initial
        toggle.click()
        assert toggle.get_attribute('aria-expanded')==initial
        assert page.locator('#gridatlas-mobile-tray>button').count()==5
        print(name,w,h,'injected candidate: geometry, hit targets, node identity and native SatNav handler PASS',flush=True)
        if CANDIDATE:
            open_map(page,CANDIDATE)
            page.wait_for_function("()=>document.documentElement.hasAttribute('data-g203-compact-dock')")
            assert row_ok(page.evaluate(GEOMETRY,SELECTORS),w,h)
            print(name,w,h,'composed candidate geometry PASS',flush=True)
        else:
            print(name,w,h,'composed candidate NOT RUN (G203_CANDIDATE_ROUTE absent)',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for w,h in VIEWS:run(browser,name,w,h)
            finally:browser.close()
