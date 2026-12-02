"""Compare the two historical SatNav panels with the integrated G203 candidate.
Run with G203_TEST_URL set to the staged numbered release, not production.
Browser simulations do not constitute physical iPhone acceptance.
"""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright, expect

READY = run_path(str(Path(__file__).with_name('convergence-browser.py')))['READY']
BASES = [
    ('V9.201', 'https://ventusltd.github.io/gridatlas/atlas/v/202612020056/'),
    ('V9.202', 'https://ventusltd.github.io/gridatlas/atlas/v/202612020205/'),
]
VIEWS = [(393, 852), (852, 393), (1440, 900), (1920, 1080)]
MEASURE = """() => {
    const p = document.querySelector('#satnav-compact'), a = document.querySelector('#satnav-access');
    const r = p.getBoundingClientRect(), s = a.getBoundingClientRect();
    return {left:r.left, right:r.right, width:r.width, top:r.top, bottom:r.bottom,
      accessTop:s.top, accessBottom:s.bottom, viewportWidth:innerWidth, viewportHeight:innerHeight,
      overflow:p.scrollWidth > p.clientWidth + 1,
      minTarget:Math.min(...[...p.querySelectorAll('button, summary, select')]
        .filter(el=>el.getClientRects().length).map(el=>el.getBoundingClientRect().height))};
}"""

def check(browser, name, url, w, h, candidate):
    with browser.new_context(viewport={'width': w, 'height': h},
                             is_mobile=w<900, has_touch=w<900,
                             geolocation={'longitude':0.1, 'latitude':51.5, 'accuracy':5},
                             permissions=['geolocation']) as ctx:
        page = ctx.new_page()
        page.goto(url, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function(READY, timeout=120000)
        panel = page.locator('#satnav-compact')
        toggle = page.locator('#satnav-toggle')
        expect(toggle).to_be_visible(timeout=30000)
        toggle.click()
        expect(panel).to_be_visible()
        page.wait_for_function("() => !!document.querySelector('#satnav-walk-start')", timeout=30000)
        m = page.evaluate(MEASURE)
        print(name, w, h, m, flush=True)
        if not candidate:
            return
        assert page.locator('#g203-satnav-panel-style').count() == 1
        assert 0 <= m['left'] <= 30 and 180 <= m['width'] <= 220, m
        assert m['right'] <= m['viewportWidth'] and m['top'] >= 0, m
        assert m['bottom'] <= m['accessTop'] + 1 and m['accessBottom'] <= m['viewportHeight'], m
        assert m['minTarget'] >= 44 and not m['overflow'], m
        for ident in ('satnav-from','satnav-to','satnav-location','satnav-stop',
                      'satnav-walk-start','satnav-walk-stop','satnav-add','satnav-edit',
                      'satnav-status','satnav-infrastructure','satnav-survey','satnav-layout','field-compass'):
            assert page.locator('#'+ident).count() == 1, ident
        page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[0.1,51.5],[0.101,51.501]])")
        before = page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getPins()")
        page.locator('#satnav-location').click()
        page.wait_for_function("() => document.querySelector('#satnav-compact').satnavSurvey.isTracking() && !!document.querySelector('#satnav-compact').satnavSurvey.getFix()",timeout=30000)
        toggle.click()
        expect(panel).to_be_hidden()
        assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
        assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getPins()") == before
        toggle.click()
        expect(panel).to_be_visible()
        assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
        assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getPins()") == before
        page.locator('#satnav-stop').click()
        assert not page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
        print(name, w, h, 'candidate panel and GPS continuity PASS', flush=True)

if __name__ == '__main__':
    candidate_url = os.environ['G203_TEST_URL']
    with sync_playwright() as p:
        for engine in os.environ.get('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
            opts = {'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if engine == 'chromium' else {}
            browser = getattr(p,engine).launch(**opts)
            try:
                for name, url in BASES + [('V9.203', candidate_url)]:
                    for w,h in VIEWS:
                        check(browser, name, url, w,h, name=='V9.203')
            finally:
                browser.close()
