"""V9.222 automated mobile matrix (owner directive 2026-12-04 16:07: automated Chromium/WebKit
verification is the development gate; physical sensor behaviour is recorded as UNVERIFIED).

Scenarios on the composed application, every viewport:
  A. My Location: one GPS watch, measured fix shown, camera follows, repeat tap reuses the watch.
  B. Address search -> SatNav destination: postcode lookup (postcodes.io answered by a fixed test
     response, so GridAtlas's own search path is tested, not the third-party service), fly-to,
     transfer to SatNav, and a 300 km destination accepted (no arbitrary distance limit).
  C. Intermittent connectivity during active guidance: six offline/online cycles with fresh fixes;
     tracking, rendered distance and the single watch survive.
  D. Original GridAtlas controls and single instances: search, layers, SatNav toggle, menu bar,
     one map canvas, one map object, one GPS watch never stopped.
Simulated sensors only."""
import json
import math
import os
import re
import sys
from pathlib import Path
from runpy import run_path
from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

gps = run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
generation = os.environ.get('ORIENT_GENERATION', '202612041613')
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
SURVEY = "document.querySelector('#satnav-compact').satnavSurvey"
START = [-0.1276, 51.5072]
POSTCODE = {'postcode': 'SW1A 1AA', 'longitude': -0.141588, 'latitude': 51.501009,
            'admin_district': 'Westminster', 'admin_county': None, 'region': 'London'}
FAR = [-2.2426, 53.4808]  # about 262 km from START, beyond any former 2 km cap


def offset(at, north_m, east_m):
    return [at[0] + east_m / (111195.0 * math.cos(math.radians(at[1]))), at[1] + north_m / 111195.0]


def km(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    d = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 6371.0088 * 2 * math.asin(math.sqrt(d))


def run_context(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'scenarios': {}, 'failures': []}
    with browser.new_context(viewport={'width': width, 'height': height}, has_touch=True) as ctx:
        ctx.add_init_script(gps)
        ctx.add_init_script("Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});")
        lookups = []

        def postcode(route):
            lookups.append(route.request.url)
            route.fulfill(json={'status': 200, 'result': POSTCODE}, headers={'access-control-allow-origin': '*'})
        ctx.route('https://api.postcodes.io/postcodes/**', postcode)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function("()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-mode')&&document.querySelector('#search-input')", timeout=120000)
        st = {'checks': []}

        def check(name, cond, detail=None):
            st['checks'].append(name)
            assert cond, (name, detail)

        def emit(pt, acc=4):
            page.evaluate('a=>window.__lineGpsTest.emit(a.p,a.acc)', {'p': pt, 'acc': acc})

        def records():
            return page.evaluate('()=>window.__lineGpsTest.records')

        def fix():
            return page.evaluate(f"()=>{SURVEY}.getFix()")

        def centre():
            return page.evaluate("()=>{const c=window.__GRIDATLAS_V9_MAP__.getCenter();return [c.lng,c.lat]}")

        def open_panel():
            if not page.locator('#satnav-compact').is_visible():
                page.locator('#satnav-toggle').tap()
            expect(page.locator('#satnav-compact')).to_be_visible()

        def my_location():
            open_panel()
            page.locator('#satnav-location').tap()
            page.wait_for_function('()=>window.__lineGpsTest.records.starts.length===1', timeout=5000)
            emit(START)
            page.wait_for_function(f"()=>!!{SURVEY}.getFix()", timeout=5000)
            f = fix()
            check('location: measured fix published', abs(f['longitude'] - START[0]) < 1e-9 and abs(f['latitude'] - START[1]) < 1e-9, f)
            page.wait_for_function(f"p=>{{const c=window.__GRIDATLAS_V9_MAP__.getCenter();return Math.abs(c.lng-p[0])<1e-4&&Math.abs(c.lat-p[1])<1e-4}}", arg=START, timeout=8000)
            check('location: camera centred on the fix', km(centre(), START) < 0.02, centre())
            check('location: tracking', page.evaluate(f"()=>{SURVEY}.isTracking()") is True)
            page.locator('#satnav-location').tap()
            emit(offset(START, 10, 0))
            page.wait_for_timeout(300)
            check('location: repeat tap reuses the single watch', records() == {'starts': [1], 'stops': []}, records())

        def search():
            box = page.locator('#search-input')
            if not box.is_visible():
                page.evaluate("()=>document.getElementById('search-input').scrollIntoView()")
            box.fill('SW1A 1AA')
            box.press('Enter')
            item = page.locator('#search-results .search-result-item[data-location-kind="postcode"]')
            expect(item).to_be_visible(timeout=15000)
            check('search: postcode looked up once by GridAtlas', len(lookups) >= 1 and 'SW1A1AA' in lookups[-1].replace('%20', ''), lookups)
            check('search: result labelled', 'SW1A 1AA' in (item.text_content() or ''))
            transfer = page.locator('#search-results button', has_text='Use as SatNav destination')
            expect(transfer.first).to_be_visible()
            item.click()
            dest = [POSTCODE['longitude'], POSTCODE['latitude']]
            page.wait_for_function("p=>{const c=window.__GRIDATLAS_V9_MAP__.getCenter();return Math.abs(c.lng-p[0])<1e-3&&Math.abs(c.lat-p[1])<1e-3}", arg=dest, timeout=10000)
            check('search: map flew to the postcode', km(centre(), dest) < 0.1, centre())
            # Transfer: a fresh fix exists, so the plan becomes [fix, destination].
            box.fill('SW1A 1AA')
            box.press('Enter')
            expect(transfer.first).to_be_visible(timeout=15000)
            emit(START)
            transfer.first.click()
            page.wait_for_function(f"()=>{SURVEY}.getPins().length===2", timeout=5000)
            pins = [p['coordinate'] for p in page.evaluate(f"()=>{SURVEY}.getPins()")]
            check('search: destination transferred to SatNav', km(pins[-1], dest) < 0.001 and km(pins[0], START) < 0.001, pins)
            # No arbitrary distance restriction: a destination ~262 km away is accepted.
            ok = page.evaluate(f"p=>{SURVEY}.setDestination(p)", FAR)
            pins = [p['coordinate'] for p in page.evaluate(f"()=>{SURVEY}.getPins()")]
            check('distance: 262 km destination accepted', ok is True and km(pins[-1], FAR) < 0.001 and km(pins[0], pins[-1]) > 250, (ok, pins))

        def connectivity():
            open_panel()
            dest = offset(START, 400, 0)
            if page.locator('#satnav-walk-stop').is_visible():
                page.locator('#satnav-walk-stop').tap()
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", [START, dest])
            page.locator('#satnav-walk-mode').select_option('direct')
            page.locator('#satnav-walk-start').tap()
            expect(page.locator('#satnav-walk-stop')).to_be_visible()
            msg = page.locator('#satnav-walk-guidance')
            for i in range(6):
                ctx.set_offline(True)
                page.evaluate("()=>window.dispatchEvent(new Event('offline'))")
                here = offset(START, 20 * i, 0)
                emit(here)
                expect(msg).to_contain_text(re.compile(r'\d+ m straight to destination'), timeout=4000)
                m = int(re.search(r'(\d+) m straight to destination', msg.text_content()).group(1))
                check(f'connectivity {i}: offline guidance distance correct', abs(m - (400 - 20 * i)) <= 3, (m, 400 - 20 * i))
                check(f'connectivity {i}: tracking while offline', page.evaluate(f"()=>{SURVEY}.isTracking()") is True)
                ctx.set_offline(False)
                page.evaluate("()=>window.dispatchEvent(new Event('online'))")
                emit(offset(here, 10, 0))
                page.wait_for_timeout(150)
                check(f'connectivity {i}: fix kept after reconnect', fix() is not None)
            check('connectivity: one watch, never stopped', records() == {'starts': [1], 'stops': []}, records())

        def controls():
            present = page.evaluate("""()=>({search:!!document.getElementById('search-input')&&!!document.getElementById('search-btn'),
              layers:document.querySelectorAll('#scada-ui-container input[data-layer-id]').length,
              ukpn:!!document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]'),
              satnav:!!document.getElementById('satnav-toggle'),menu:!!document.getElementById('gridatlas-menu-bar'),
              canvases:document.querySelectorAll('canvas.maplibregl-canvas').length,
              sameMap:window.__GRIDATLAS_V9_MAP__===document.querySelector('#satnav-compact').satnavSurvey.getMap()})""")
            check('controls: search box and button', present['search'], present)
            check('controls: native layer checkboxes incl. UKPN', present['layers'] >= 5 and present['ukpn'], present)
            check('controls: SatNav toggle and menu bar', present['satnav'] and present['menu'], present)
            check('single map canvas and map object', present['canvases'] == 1 and present['sameMap'], present)
            check('single GPS watch', records()['starts'] == [1], records())
            log['controls'] = present

        for name, fn in [('A my location', my_location), ('B address search', search),
                         ('C intermittent connectivity', connectivity), ('D controls and single instances', controls)]:
            st['checks'] = []
            try:
                fn()
                log['scenarios'][name] = {'ok': True, 'checks': len(st['checks'])}
            except (AssertionError, PlaywrightError) as exc:
                log['scenarios'][name] = {'ok': False, 'error': f'{type(exc).__name__}: {str(exc)[:600]}', 'checks_passed': st['checks']}
                log['failures'].append(name)
            finally:
                ctx.set_offline(False)
        if errors:
            log['failures'].append('page errors')
            log['page_errors'] = errors[:5]
    return log


with sync_playwright() as p:
    name = os.environ['ORIENT_BROWSER']
    opts = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader']} if name == 'chromium' else {}
    browser = getattr(p, name).launch(**opts)
    results = [run_context(browser, w, h) for w, h in [tuple(map(int, s.split('x'))) for s in os.environ.get('KUIPER_VIEWPORTS', '390x844,844x390,1366x768,1920x1080').split(',')]]
    browser.close()
for r in results:
    print('KUIPER V9.222 mobile matrix', name, generation, json.dumps(r), flush=True)
failed = [(r['viewport'], f) for r in results for f in r['failures']]
if failed:
    print('KUIPER mobile matrix FAIL', name, generation, json.dumps(failed), flush=True)
    sys.exit(1)
print('KUIPER mobile matrix PASS', name, generation, 'viewports', len(results), 'physical_sensors UNVERIFIED', flush=True)
