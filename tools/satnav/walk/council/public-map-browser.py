"""Check the normal phone map and its automatic Bristol routing in both engines."""
import functools
import json
import os
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
gate = run_path(str(HERE.parent / 'gate/browser.py'))
tap_endpoint = run_path(str(ROOT / 'tools/satnav/pedestrian-pilot/bristol-browser.py'))['tap_endpoint']
ENTRY = '/atlas/v/satnav-road-to-field-202611281640/'


def check(browser, url, width, height):
    with browser.new_context(viewport={'width': width, 'height': height}, is_mobile=True, has_touch=True) as ctx:
        ctx.route('**/*', functools.partial(gate['network'], host=urlsplit(url).hostname, broken_road=False))
        page = ctx.new_page()
        requests = []
        page.on('request', lambda request: requests.append(urlsplit(request.url).path))
        page.goto(url, wait_until='commit')
        page.wait_for_function("document.querySelector('#satnav-layout') && document.querySelector('#satnav-walk-mode') && document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')", timeout=60000)
        expect(page.locator('#satnav-bristol')).to_have_count(0)
        mode = page.locator('#satnav-walk-mode')
        expect(mode).to_have_value('direct')

        paths = json.loads((HERE / 'bristol-footpaths.geojson').read_bytes())['features']
        lines = {f['properties']['ROUTE_CODE']: f['geometry']['coordinates'] for f in paths}
        tap_endpoint(page, 'from', lines['BCC/21/10'][0])
        tap_endpoint(page, 'to', lines['BCC/21/30'][-1])
        mode.select_option('walking')
        guide = page.locator('#satnav-walk-guidance')
        expect(guide).to_contain_text('Walking route ready', timeout=15000)
        source = page.locator('#satnav-walk-source')
        source.locator('summary').tap()
        expect(source).to_contain_text('Bristol City Council')
        source.locator('summary').tap()

        tap_endpoint(page, 'to', [-0.1276, 51.5072])
        expect(guide).to_contain_text('Walking route unavailable here')
        expect(source).to_be_hidden()
        expect(page.locator('#satnav-bristol')).to_have_count(0)
        assert not any(path.endswith('/pedestrian-pilot/bristol.mjs') for path in requests)
        assert any(path.endswith('/walk/council/bristol-footpaths.geojson') for path in requests)
        print(f'{browser.browser_type.name} {width}×{height}: public map, Bristol routing, attribution and coverage passed', flush=True)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(gate['QuietHandler'], directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = os.environ.get('SATNAV_TEST_URL', f'http://127.0.0.1:{server.server_port}{ENTRY}')
        with sync_playwright() as pw:
            for engine in os.environ.get('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
                options = {}
                if engine == 'chromium':
                    options['args'] = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader']
                    if os.environ.get('CHROMIUM_PATH'):
                        options['executable_path'] = os.environ['CHROMIUM_PATH']
                with getattr(pw, engine).launch(**options) as browser:
                    for size in ((390, 664), (664, 390)):
                        check(browser, url, *size)
    finally:
        server.shutdown()
        server.server_close()
