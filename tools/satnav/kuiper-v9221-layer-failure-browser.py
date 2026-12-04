"""V9.221 mandate check: a failed geographical (layer) request must not terminate navigation.
Simulated GPS and compass in Chromium/WebKit engines; NOT physical iPhone evidence.

Bounded scenarios on the actual composed application (ORIENT_GENERATION, default 202612041230):
  A. UKPN secondary viewport Parquet request is network-aborted while walking.
  B. The 11 kV layer data request is network-aborted while walking.
  C. The UKPN route is restored and a new viewport request must succeed (failure is not sticky).
For each: the layer must reach its FAIL state (proving the failure path ran), while
isTracking stays true, exactly one geolocation watch exists and none is cleared, the
measured fix follows every fresh simulated fix, the direction arrow stays visible,
the page does not crash, reload or raise an uncaught error."""
import json
import os
import time
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

here = Path(__file__).resolve().parent
gps = run_path(str(here / 'compact-browser.py'))['GPS_SPY']
name = os.environ.get('ORIENT_BROWSER', 'chromium')
generation = os.environ.get('ORIENT_GENERATION', '202612041230')
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
start = [-.12, 51.5]
target = [-.12, 51.501]  # due north, ~111 m
INIT = """(()=>{Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});})();"""
EMIT = """h=>{const e=new Event('deviceorientation');Object.defineProperties(e,{webkitCompassHeading:{value:h},webkitCompassAccuracy:{value:3},beta:{value:0},gamma:{value:0}});window.dispatchEvent(e);}"""
STATE = """()=>{const s=document.querySelector('#satnav-compact').satnavSurvey,f=s.getFix(),a=document.querySelector('#orient17a-arrow');
 return {tracking:s.isTracking(),fix:f&&[f.longitude,f.latitude],gps:window.__lineGpsTest.records,arrowVisible:!!a&&!a.hasAttribute('hidden'),
  ukpn:document.getElementById('lbl-ukpn_secondary')?.textContent??null,kv11:document.getElementById('lbl-11kv')?.textContent??null,
  ukpnData:window.__GRIDATLAS_UKPN_DATA__,mapSame:window.__GRIDATLAS_V9_MAP__===window.__lfMap,route:location.pathname}}"""
UKPN_DATA = '**/ukpn-secondary/**/*.parquet'


def is_11kv_data(url):
    path = url.split('?')[0].lower()
    return '11kv' in path and not path.endswith(('.js', '.mjs', '.css', '.pbf', '.html'))


def main():
    log = {'browser': name, 'generation': generation, 'scenarios': {}}
    with sync_playwright() as p:
        opts = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader']} if name == 'chromium' else {}
        browser = getattr(p, name).launch(**opts)
        ctx = browser.new_context(viewport={'width': 393, 'height': 852}, has_touch=True)
        ctx.add_init_script(gps)
        ctx.add_init_script(INIT)
        page = ctx.new_page()
        crashes, errors, nav, console_errors, aborted = [], [], [], [], []
        page.on('crash', lambda: crashes.append('crash'))
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: console_errors.append(m.text[:240]) if m.type == 'error' else None)
        page.on('framenavigated', lambda f: nav.append(f.url) if f == page.main_frame else None)
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function("()=>{const s=document.querySelector('#satnav-compact')?.satnavSurvey;return s?.getMap()?.getLayer('l-sat')&&s.getMap().getLayer('l-ukpn_secondary')&&s.getMap().getLayer('l-11kv')&&document.querySelector('#satnav-walk-mode')&&document.querySelector('#field-compass-toggle')&&document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]')}", timeout=120000)
        baseline_nav = len(nav)
        page.evaluate("()=>{window.__lfMap=window.__GRIDATLAS_V9_MAP__;}")

        # Route-abort is installed BEFORE any layer is enabled, so the first real request fails.
        def abort(route, label):
            aborted.append([label, route.request.url[:160]])
            route.abort('failed')
        page.route(UKPN_DATA, lambda r: abort(r, 'ukpn'))
        page.route(is_11kv_data, lambda r: abort(r, '11kv'))

        if not page.locator('#satnav-compact').is_visible():
            page.locator('#satnav-toggle').tap()
        page.evaluate("pts=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)", [start, target])
        page.locator('#satnav-walk-mode').select_option('direct')
        page.locator('#satnav-walk-start').tap()
        lat = [start[1]]

        def fix(step=0.0):
            lat[0] = start[1] + step
            page.evaluate("a=>window.__lineGpsTest.emit(a,3)", [start[0], lat[0]])

        def heading(h=0):
            page.evaluate(EMIT, h)

        fix()
        page.locator('#field-compass-toggle').tap()
        expect(page.locator('#field-compass-toggle')).to_have_attribute('aria-pressed', 'true')
        for _ in range(4):
            fix()
            heading(0)
            page.wait_for_timeout(120)
        expect(page.locator('#orient17a-arrow')).to_be_visible(timeout=10000)
        s0 = page.evaluate(STATE)
        assert s0['tracking'] and s0['gps'] == {'starts': [1], 'stops': []} and s0['fix'], s0
        log['before'] = s0

        def check_live(tag, s, expect_lat):
            assert not crashes and len(nav) == baseline_nav and s['mapSame'] and s['route'].endswith(f'/atlas/v/{generation}/'), (tag, crashes, nav, s)
            assert s['tracking'], (tag, 'navigation terminated', s)
            assert s['gps'] == {'starts': [1], 'stops': []}, (tag, 'watch changed', s)
            assert s['fix'] and abs(s['fix'][1] - expect_lat) < 1e-9, (tag, 'measured fix did not follow', expect_lat, s)
            assert not errors, (tag, errors)

        def walk_until(tag, done, limit_s):
            """Keep walking (fresh fix + heading every ~0.5 s) until done(state) or the bound expires."""
            samples, hidden, t0, i = 0, 0, time.monotonic(), 0
            while True:
                i += 1
                fix((i % 20) * 0.00001)  # creep north 0..~22 m, stays far from arrival
                heading(0)
                page.wait_for_timeout(500)
                s = page.evaluate(STATE)
                check_live(tag, s, lat[0])
                samples += 1
                hidden += 0 if s['arrowVisible'] else 1
                if done(s):
                    return s, samples, hidden, round(time.monotonic() - t0, 1)
                assert time.monotonic() - t0 < limit_s, (tag, 'bound expired before layer settled', s, aborted)

        # A. UKPN viewport Parquet aborted mid-walk.
        page.evaluate("()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id=ukpn_secondary]');if(!b.checked)b.click();window.__GRIDATLAS_V9_MAP__.jumpTo({zoom:15});}")
        s, n, hidden, secs = walk_until('A', lambda s: 'FAIL' in (s['ukpn'] or ''), 150)
        assert any(a[0] == 'ukpn' for a in aborted), ('A', 'no UKPN request was aborted', aborted)
        for _ in range(3):
            fix(); heading(0); page.wait_for_timeout(150)
        expect(page.locator('#orient17a-arrow')).to_be_visible(timeout=5000)
        check_live('A-after', page.evaluate(STATE), lat[0])
        # Observational (not asserted): how many UKPN Parquet re-requests a persistent failure
        # causes during a fixed 30 s walk (one fresh fix + heading every ~0.5 s, follow camera on).
        r0, a0 = page.evaluate("()=>window.__GRIDATLAS_UKPN_DATA__.mapRequests"), len(aborted)
        t1 = time.monotonic()
        while time.monotonic() - t1 < 30:
            fix(); heading(0); page.wait_for_timeout(500)
        check_live('A-retry-window', page.evaluate(STATE), lat[0])
        log['ukpn_failed_retry_30s'] = {'mapRequests_delta': page.evaluate("()=>window.__GRIDATLAS_UKPN_DATA__.mapRequests") - r0, 'aborted_delta': len(aborted) - a0}
        log['scenarios']['A_ukpn_abort'] = {'label': s['ukpn'], 'samples': n, 'arrow_hidden_samples': hidden, 'seconds': secs, 'mapRequests': s['ukpnData'].get('mapRequests')}

        # B. 11 kV layer data aborted mid-walk (zoom >= 13.5 makes it eligible).
        page.evaluate("()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id=\"11kv\"]');if(!b.checked)b.click();window.__GRIDATLAS_V9_MAP__.jumpTo({zoom:15.2});}")
        s, n, hidden, secs = walk_until('B', lambda s: 'FAIL' in (s['kv11'] or ''), 90)
        assert any(a[0] == '11kv' for a in aborted), ('B', 'no 11 kV request was aborted', aborted)
        for _ in range(3):
            fix(); heading(0); page.wait_for_timeout(150)
        expect(page.locator('#orient17a-arrow')).to_be_visible(timeout=5000)
        check_live('B-after', page.evaluate(STATE), lat[0])
        log['scenarios']['B_11kv_abort'] = {'label': s['kv11'], 'samples': n, 'arrow_hidden_samples': hidden, 'seconds': secs}

        # C. Restore the network for UKPN; a new viewport query must succeed while walking.
        page.unroute(UKPN_DATA)
        before = page.evaluate("()=>window.__GRIDATLAS_UKPN_DATA__.viewportQueries||0")
        page.evaluate("()=>{const m=window.__GRIDATLAS_V9_MAP__;m.jumpTo({center:[m.getCenter().lng+0.002,m.getCenter().lat],zoom:15});}")
        s, n, hidden, secs = walk_until('C', lambda s: (s['ukpnData'].get('viewportQueries') or 0) > before, 150)
        log['scenarios']['C_ukpn_recovery'] = {'label': s['ukpn'], 'samples': n, 'arrow_hidden_samples': hidden, 'seconds': secs, 'viewportQueries': s['ukpnData'].get('viewportQueries'), 'mapRows': s['ukpnData'].get('mapRows')}

        final = page.evaluate(STATE)
        check_live('final', final, lat[0])
        assert not crashes and not errors and len(nav) == baseline_nav, (crashes, errors, nav)
        log['aborted_total'] = {k: sum(1 for a in aborted if a[0] == k) for k in ('ukpn', '11kv')}
        log['aborted_urls'] = sorted({a[1] for a in aborted})
        log['console_errors'] = console_errors[-12:]
        log['final'] = {k: final[k] for k in ('tracking', 'fix', 'gps', 'arrowVisible', 'ukpn', 'kv11')}
        log['result'] = 'pass'
        print(json.dumps(log), flush=True)
        ctx.close()
        browser.close()


if __name__ == '__main__':
    main()
