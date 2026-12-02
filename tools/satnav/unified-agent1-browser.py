"""Real unified composition: native search, independent panel and GPS state."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent
compact = run_path(str(root / 'compact-browser.py'))
convergence = run_path(str(root / 'convergence-browser.py'))
site = os.getenv('UNIFIED_TEST_URL', 'http://127.0.0.1:8873/atlas/v/satnav-unified-agent1-ci/')
out = Path('work/unified-agent1')
out.mkdir(parents=True, exist_ok=True)

def check(browser, name, width, height):
    with browser.new_context(viewport={'width':width,'height':height},
                             is_mobile=width<900,has_touch=width<900) as ctx:
        ctx.add_init_script(compact['GPS_SPY'])
        page = ctx.new_page()
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function(convergence['READY'], timeout=120000)
        toggle = page.locator('#satnav-toggle')
        panel = page.locator('#satnav-compact')
        search = page.locator('#search-input')
        expect(toggle).to_be_visible()
        expect(search).to_be_visible()
        expect(panel).to_be_hidden()
        expect(toggle).to_have_attribute('aria-expanded','false')
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[],'stops':[]}
        page.evaluate("""() => {
            window.__unifiedTestMap=window.__GRIDATLAS_V9_MAP__;
            window.__unifiedTestMap.jumpTo({center:[-.4,51.55],zoom:12});
        }""")
        page.screenshot(path=str(out/f'{name}-{width}x{height}-default.png'))
        toggle.click()
        expect(panel).to_be_visible()
        expect(search).to_be_visible()
        expect(toggle).to_have_attribute('aria-expanded','true')
        page.evaluate("""() => {
            document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[-.4,51.55],[-.4,51.555]]);
        }""")
        page.locator('#satnav-walk-start').click()
        page.evaluate("window.__lineGpsTest.emit([-.4,51.5505],4)")
        page.wait_for_function(convergence['LINE'],timeout=15000)
        before = page.evaluate("""() => {
          const s=document.querySelector('#satnav-compact').satnavSurvey,m=s.getMap();
          return {pins:s.getPins(),center:m.getCenter().toArray(),zoom:m.getZoom(),bearing:m.getBearing()};
        }""")
        page.screenshot(path=str(out/f'{name}-{width}x{height}-open.png'))
        toggle.click()
        expect(panel).to_be_hidden()
        expect(search).to_be_visible()
        expect(toggle).to_contain_text('GPS active')
        page.evaluate("window.__lineGpsTest.emit([-.4,51.551],4)")
        page.wait_for_function(convergence['LINE'],timeout=15000)
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[]}
        assert page.evaluate("""() => window.__unifiedTestMap===window.__GRIDATLAS_V9_MAP__
          && document.querySelector('#satnav-compact').satnavSurvey.getMap()===window.__unifiedTestMap""")
        toggle.click()
        expect(panel).to_be_visible()
        assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getPins()") == before['pins']
        assert page.evaluate("window.__unifiedTestMap.getZoom()") == before['zoom']
        assert page.evaluate("window.__unifiedTestMap.getBearing()") == before['bearing']
        page.locator('#satnav-walk-stop').click()
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[1]}
        print(f'{name} {width}x{height}: native search, collapsed controls, retained map and plan, one watch PASS',flush=True)

if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**opts)
            try:
                for width,height in [(393,852),(852,393),(1440,900)]:
                    check(browser,name,width,height)
            finally:
                browser.close()
