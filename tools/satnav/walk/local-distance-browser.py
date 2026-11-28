"""Exercise the switch from the fictional entrance to a personal walk with synthetic GPS."""
import functools
import os
import re
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
gate = run_path(str(HERE / 'gate/browser.py'))
helpers = gate['HELPERS']
tap = run_path(str(HERE.parent / 'pedestrian-pilot/bristol-browser.py'))['tap_endpoint']
ENTRY = '/atlas/v/satnav-road-to-field-202611281800/'


def check(browser, size, url):
    with browser.new_context(viewport=dict(zip(('width', 'height'), size)), is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(helpers['GPS_SPY'])
        ctx.route('**/*', functools.partial(gate['network'], host='127.0.0.1', broken_road=False))
        page = ctx.new_page()
        page.goto(url + '?pilot', wait_until='commit')
        page.wait_for_function("window.__GRIDATLAS_V9_MAP__?.getLayer('l-sat') && document.querySelector('#satnav-start-field')", timeout=60_000)
        sample = helpers['pins'](page, 3)
        gps, local_to = page.evaluate("""() => {
          const api = document.querySelector('#satnav-compact').satnavSurvey;
          const turningPin = api.getPins()[1].coordinate;
          return [77.84, 77.20].map(km => api.maths.destinationPoint(...turningPin, km, 85.1));
        }""")
        mode = page.locator('#satnav-walk-mode')
        start = page.locator('#satnav-walk-start')
        stop = page.locator('#satnav-walk-stop')
        guide = page.locator('#satnav-walk-guidance')
        start.tap()
        helpers['emit_fix'](page, gps, 7)
        helpers['measured'](page, gps)
        tap(page, 'to', local_to)
        expect(mode).to_have_value('direct')
        local = helpers['pins'](page, 2)
        assert local[0]['at'] == gps and local[0]['role'] == 'start-point'
        assert helpers['surface_distance'](local[1]['at'], local_to) < 2
        expect(guide).to_contain_text(re.compile(r'63[89] m to destination|64[012] m to destination'))
        expect(guide).not_to_contain_text('Waypoint')
        expect(page.locator('#satnav-status')).not_to_contain_text(' km')
        assert page.evaluate('window.__lineGpsTest.records.starts') == [1]

        # A waypoint explicitly chosen by the user must still be followed.
        tap(page, 'add', sample[1]['at'])
        personal = helpers['pins'](page, 3)
        expect(guide).to_contain_text('straight to destination')
        expect(guide).to_contain_text('77.84 km to waypoint')
        expect(guide).to_contain_text('155.04 km remaining via pins')
        mode.select_option('gate')
        assert helpers['pins'](page, 3, personal) == sample
        mode.select_option('direct')
        assert helpers['pins'](page, 3, sample) == personal
        expect(guide).to_contain_text('155.04 km remaining via pins')
        page.locator('#satnav-undo').tap()
        assert helpers['pins'](page, 2) == local
        expect(guide).not_to_contain_text(' km')
        stop.tap()
        assert page.evaluate('window.__lineGpsTest.records') == {'starts': [1], 'stops': [1]}

        # No location permission or GPS observation yet. Cancelling an edit
        # leaves the replay visible. Committing a personal TO drops its pins.
        page.reload(wait_until='commit')
        page.wait_for_function("window.__GRIDATLAS_V9_MAP__?.getLayer('l-sat') && document.querySelector('#satnav-start-field')", timeout=60_000)
        assert helpers['pins'](page, 3) == sample
        page.locator('#satnav-to').tap()
        page.locator('#satnav-to').tap()
        assert helpers['pins'](page, 3) == sample
        mode.select_option('direct')
        assert helpers['pins'](page, 0) == []
        mode.select_option('gate')
        tap(page, 'to', local_to)
        solo = helpers['pins'](page, 1)
        assert solo[0]['role'] == 'destination-point'
        start.tap()
        helpers['emit_fix'](page, gps, 7)
        helpers['measured'](page, gps)
        assert helpers['pins'](page, 2)[0]['at'] == gps
        expect(guide).to_contain_text('m to destination')
        expect(guide).not_to_contain_text(' km')
        stop.tap()
        print(f'{browser.browser_type.name} {size}: local destination, intentional via, restored plan and fresh GPS passed', flush=True)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(gate['QuietHandler'], directory=gate['ROOT'])) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}' + os.environ.get('SATNAV_JOB_ENTRY', ENTRY)
        with sync_playwright() as playwright:
            for engine in os.environ.get('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
                options = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']} if engine == 'chromium' else {}
                if engine == 'chromium' and os.environ.get('CHROMIUM_PATH'):
                    options['executable_path'] = os.environ['CHROMIUM_PATH']
                with getattr(playwright, engine).launch(**options) as browser:
                    for size in ((390, 664), (664, 390)):
                        check(browser, size, url)
        server.shutdown()
