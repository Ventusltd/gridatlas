"""Combined regional/SatNav browser acceptance; uses the existing GPS boundary spy."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

compact = run_path(str(Path(__file__).resolve().parent / 'compact-browser.py'))
SITE = 'http://127.0.0.1:8873/atlas/v/satnav-convergence-ci/'
READY = """() => {
 const s=document.querySelector('#satnav-compact')?.satnavSurvey;
 return s?.getMap()?.getLayer('l-ukpn_secondary') && s.getMap().getLayer('l-11kv')
 && !document.querySelector('#satnav-ukpn').disabled && !document.querySelector('#satnav-osm11').disabled;
}"""
LINE = """() => {
 const m=window.__GRIDATLAS_V9_MAP__, id='gridatlas-satnav-waypoints-line';
 const layer=m?.getLayer(id), order=m?.getStyle().layers.map(l=>l.id) || [];
 const data=m?.getSource('gridatlas-satnav-waypoints')?.serialize().data;
 return !!layer && m.getLayoutProperty(id,'visibility')!=='none'
 && data?.features?.some(f=>f.properties.role==='selected-section')
 && order.indexOf(id)>order.indexOf('l-ukpn_secondary')
 && order.indexOf(id)>order.indexOf('l-11kv');
}"""

def check(browser, engine, viewport):
    with browser.new_context(viewport=viewport, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(compact['GPS_SPY'])
        page=ctx.new_page()
        page.goto(SITE,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function(READY,timeout=120000)
        page.evaluate("""() => {
          const s=document.querySelector('#satnav-compact').satnavSurvey;
          s.getMap().jumpTo({center:[-0.4,51.55],zoom:12});
          s.replacePlan([[-0.4,51.55],[-0.4,51.555]]);
        }""")
        page.locator('#satnav-walk-start').tap()
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.5505],4)")
        guidance=page.locator('#satnav-walk-guidance')
        expect(guidance).to_contain_text('Direct to pin',timeout=15000)
        page.wait_for_function(LINE,timeout=15000)
        before=guidance.inner_text()
        page.locator('#satnav-infrastructure summary').tap()
        for key, native in [('ukpn','ukpn_secondary'),('osm11','11kv')]:
            control=page.locator('#satnav-'+key)
            checkbox=page.locator('#scada-ui-container input[data-layer-id="'+native+'"]')
            if checkbox.is_checked():
                control.tap()
            control.tap()
            expect(control).to_have_attribute('aria-pressed','true')
            assert checkbox.is_checked()
            page.wait_for_function("""id => window.__GRIDATLAS_V9_MAP__.getSource('src-'+id)
                ?.serialize().data?.features?.length>0""",arg=native,timeout=120000)
            page.wait_for_function(LINE,timeout=15000)
            assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[]}
            assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
            page.evaluate("window.__lineGpsTest.emit([-0.4,51.551],4)")
            expect(guidance).to_contain_text('Direct to pin')
        expect(guidance).not_to_have_text(before)
        for key,native in [('osm11','11kv'),('ukpn','ukpn_secondary')]:
            page.locator('#satnav-'+key).tap()
            assert not page.locator('#scada-ui-container input[data-layer-id="'+native+'"]').is_checked()
            page.wait_for_function(LINE,timeout=15000)
        page.locator('#satnav-infrastructure summary').tap()
        page.locator('#satnav-walk-stop').tap()
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[1]}
        print(f'{engine} {viewport}: combined candidate, native layer hydration, protected direct line and one GPS watch PASS',flush=True)

if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.environ.get('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            options={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**options)
            try:
                for viewport in [{'width':393,'height':852},{'width':852,'height':393}]:
                    check(browser,name,viewport)
            finally:
                browser.close()
