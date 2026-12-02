"""G203: real pinned UKPN viewport, no duplicate download, source eviction and neon regression."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent
ready=run_path(str(root/'convergence-browser.py'))['READY']
site='http://127.0.0.1:8873'+os.environ['G203_CANDIDATE_ROUTE']
def run(browser,name):
    with browser.new_context(viewport={'width':393,'height':852},has_touch=True) as ctx:
        page=ctx.new_page()
        page.goto(site,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function(ready,timeout=120000)
        page.wait_for_function("()=>document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]')")
        page.evaluate("""()=>{const m=window.__GRIDATLAS_V9_MAP__,box=document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]');if(box.checked)throw Error('UKPN not opt-in');m.jumpTo({center:[0.1,51.5],zoom:13});box.click()}""")
        page.wait_for_function("""()=>{const d=window.__GRIDATLAS_UKPN_DATA__,s=window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary')?.serialize().data;return d.viewportQueries>=1&&s?.features?.length>0&&s.features.length<54558}""",timeout=120000)
        first=page.evaluate("""()=>{const d=window.__GRIDATLAS_UKPN_DATA__,s=window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data;return {rows:s.features.length,requests:d.mapRequests,queries:d.viewportQueries}}""")
        page.evaluate("()=>window.__GRIDATLAS_V9_MAP__.jumpTo({center:[0.7,51.6],zoom:13})")
        page.wait_for_function("n=>window.__GRIDATLAS_UKPN_DATA__.viewportQueries>n",arg=first['queries'],timeout=120000)
        page.wait_for_function("""()=>{const s=window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data;return s.features.length>0&&s.features.every(f=>f.geometry.coordinates[0]>0.3)}""",timeout=120000)
        second=page.evaluate("()=>({...window.__GRIDATLAS_UKPN_DATA__})")
        assert first['requests']==second['mapRequests']==1,(first,second)
        page.evaluate("()=>document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]').click()")
        page.wait_for_function("()=>window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary').serialize().data.features.length===0",timeout=30000)
        print(name,'real UKPN viewport and eviction PASS',first,second,flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.environ.get('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            b=getattr(p,name).launch(**opts)
            try:run(b,name)
            finally:b.close()
