"""Exact-composition GPS movement regression; only the GPS sensor is simulated."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parent
GPS_SPY = run_path(str(ROOT / 'compact-browser.py'))['GPS_SPY']
CONVERGENCE = run_path(str(ROOT / 'convergence-browser.py'))
LINE = CONVERGENCE['LINE']
SITE = os.environ['UNIFIED_TEST_URL']
OUT = Path('work/unified-gps-movement')
OUT.mkdir(parents=True, exist_ok=True)

FIX_AT = """at => {
 const m = window.__GRIDATLAS_V9_MAP__;
 const src = m?.getSource('gridatlas-satnav-position');
 const data = src?.serialize()?.data;
 const f = data?.features?.find(f => f.properties.role === 'measured-gps');
 return JSON.stringify(f?.geometry.coordinates) === JSON.stringify(at);
}"""
NO_FIX = """() => {
 const data = window.__GRIDATLAS_V9_MAP__.getSource('gridatlas-satnav-position')?.serialize()?.data;
 return Array.isArray(data?.features) && !data.features.some(f => f.properties.role === 'measured-gps');
}"""
PLAN = "document.querySelector('#satnav-compact').satnavSurvey.getPins()"
WATCH = 'window.__lineGpsTest.records'


def check(browser, engine, width, height):
    with browser.new_context(viewport={'width': width, 'height': height},
                             is_mobile=width < 900, has_touch=width < 900) as ctx:
        ctx.add_init_script(GPS_SPY)
        page = ctx.new_page()
        page.goto(SITE, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function(CONVERGENCE['READY'], timeout=120000)
        toggle = page.locator('#satnav-toggle')
        panel = page.locator('#satnav-compact')
        expect(toggle).to_be_visible(timeout=120000)
        expect(panel).to_be_hidden()
        assert page.evaluate(WATCH) == {'starts': [], 'stops': []}
        page.evaluate("""() => {
          const s = document.querySelector('#satnav-compact').satnavSurvey;
          window.__movementMap = s.getMap();
          s.getMap().jumpTo({center:[-.4,51.55],zoom:16,bearing:20});
          s.replacePlan([[-.4,51.55],[-.4,51.555]]);
        }""")
        toggle.click()
        page.locator('#satnav-walk-start').click()
        first, second, third = [-.4,51.5505], [-.4,51.551], [-.4,51.5515]
        page.evaluate('at => window.__lineGpsTest.emit(at,4)', first)
        page.wait_for_function(FIX_AT, arg=first, timeout=15000)
        page.wait_for_function(LINE, timeout=15000)
        pins = page.evaluate(PLAN)
        guidance = page.locator('#satnav-walk-guidance')
        expect(guidance).to_contain_text('Direct to pin')
        initial_guidance = guidance.inner_text()
        toggle.click()
        expect(panel).to_be_hidden()
        for fix in (second, third):
            page.evaluate('at => window.__lineGpsTest.emit(at,4)', fix)
            page.wait_for_function(FIX_AT, arg=fix, timeout=15000)
            page.wait_for_function(LINE, timeout=15000)
            assert page.evaluate(WATCH) == {'starts': [1], 'stops': []}
            assert page.evaluate(PLAN) == pins
            assert page.evaluate('window.__movementMap === window.__GRIDATLAS_V9_MAP__')
        page.screenshot(path=str(OUT / f'{engine}-{width}x{height}-hidden.png'))
        toggle.click()
        expect(panel).to_be_visible()
        expect(guidance).to_contain_text('Direct to pin')
        expect(guidance).not_to_have_text(initial_guidance)
        page.locator('#satnav-walk-stop').click()
        assert page.evaluate(WATCH) == {'starts': [1], 'stops': [1]}
        page.wait_for_function(NO_FIX, timeout=15000)
        page.evaluate('at => window.__lineGpsTest.emit(at,4)', first)
        page.wait_for_function(NO_FIX, timeout=15000)
        assert page.evaluate(PLAN) == pins
        print(f'{engine} {width}x{height}: moving GPS coordinates, hidden-panel guidance, plan/map identity, stop PASS', flush=True)


if __name__ == '__main__':
    with sync_playwright() as p:
        for engine in os.getenv('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
            opts = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader']} if engine == 'chromium' else {}
            browser = getattr(p, engine).launch(**opts)
            try:
                for width, height in [(393,852),(852,393),(1440,900)]:
                    check(browser, engine, width, height)
            finally:
                browser.close()
