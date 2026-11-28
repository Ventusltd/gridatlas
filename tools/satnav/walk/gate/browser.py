"""Gate acceptance through the isolated GridAtlas phone map with synthetic GPS."""
import functools
import math
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[4]
HELPERS = run_path(str(ROOT / 'tools/satnav/waypoint-browser.py'))
PILOT = '/atlas/v/satnav-gate-pilot/?pilot'
MAP = 'window.__GRIDATLAS_V9_MAP__'
GATE = [-1.5, 51.5]


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def point(east, north):
    return [GATE[0] + east / (111319.49 * math.cos(math.radians(GATE[1]))),
            GATE[1] + north / 111319.49]


def emit(page, east, north, accuracy=4):
    at = point(east, north)
    HELPERS['emit_fix'](page, at, accuracy)
    HELPERS['measured'](page, at)


def network(route, host, broken_road):
    url = urlsplit(route.request.url)
    if broken_road and url.path.endswith('/pilot/road.json'):
        return route.fulfill(status=503, body='Road fixture unavailable')
    if url.hostname == host or url.scheme in ('blob', 'data'):
        return route.continue_()
    if url.hostname == 'cdn.jsdelivr.net' and '/maplibre-gl@3.6.2/dist/' in url.path:
        directory = os.environ.get('MAPLIBRE_DIST')
        if directory:
            return route.fulfill(path=Path(directory) / Path(url.path).name,
                                 headers={'Access-Control-Allow-Origin': '*'})
        return route.continue_()
    if url.path.endswith('/style.json'):
        return route.fulfill(json={'version': 8, 'sources': {}, 'layers': [
            {'id': 'background', 'type': 'background', 'paint': {'background-color': '#18232b'}}]},
            headers={'Access-Control-Allow-Origin': '*'})
    return route.abort()


def check_baseline(browser, engine, base):
    with browser.new_context(viewport={'width': 390, 'height': 664}, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(HELPERS['GPS_SPY'])
        ctx.route('**/*', functools.partial(network, host=urlsplit(base).hostname, broken_road=False))
        page = ctx.new_page()
        page.goto(base, wait_until='commit')
        page.wait_for_function("document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat') && document.querySelector('#satnav-walk-start')", timeout=60000)
        for control, at in [('from',point(-60,0)), ('to',point(0,60)), ('add',GATE)]:
            page.locator('#satnav-' + control).tap()
            pixel = HELPERS['clear_map_pixel'](page, 14)
            page.evaluate("""([at,x,y]) => {
              const m=window.__GRIDATLAS_V9_MAP__, r=m.getCanvas().getBoundingClientRect();
              m.easeTo({center:at,zoom:18,offset:[x-r.left-r.width/2,y-r.top-r.height/2],duration:0});
            }""", [at,pixel['x'],pixel['y']])
            page.touchscreen.tap(pixel['x'],pixel['y'])
        planned = HELPERS['pins'](page, 3)
        assert HELPERS['surface_distance'](GATE, planned[1]['at']) < 1
        page.locator('#satnav-walk-start').tap()
        guide = page.locator('#satnav-walk-guidance')
        emit(page, -60, 0)
        expect(guide).to_contain_text('Waypoint 1 of 2')
        emit(page, 0, -8)
        expect(guide).to_contain_text('Waypoint 2 of 2')
        page.locator('#satnav-walk-stop').tap()
        print(f'{engine} baseline · FROM, TO and + Pin reproduced the 8 m false advance', flush=True)


def check(browser, engine, width, height, url, broken_road=False):
    with browser.new_context(viewport={'width': width, 'height': height}, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(HELPERS['GPS_SPY'])
        ctx.route('**/*', functools.partial(network, host=urlsplit(url).hostname, broken_road=broken_road))
        page = ctx.new_page()
        page.goto(url, wait_until='commit')
        page.wait_for_function("document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat') && document.querySelector('#satnav-start-field')", timeout=60000)
        start, stop = page.locator('#satnav-walk-start'), page.locator('#satnav-walk-stop')
        guide, manual = page.locator('#satnav-walk-guidance'), page.locator('#satnav-start-field')
        initial = HELPERS['pins'](page, 3)
        assert initial[-1]['at'] == [-1.4995671, 51.5002695]
        assert page.evaluate('window.__lineGpsTest.records.starts') == []
        if broken_road:
            expect(guide).to_contain_text('Saved road unavailable')
            manual.tap()
            emit(page, 0, 12)
            expect(guide).to_contain_text('Field · Straight line · Turning pin')
            emit(page, 0, 30)
            expect(guide).to_contain_text('Pilot asset')
            assert HELPERS['pins'](page, 3) == initial
            stop.tap()
            print(f'{engine} {width}×{height} · HTTP 503 kept the field plan available', flush=True)
            return

        expect(guide).to_contain_text('63 m saved driving route · 60 m field')
        assert page.evaluate(MAP + ".getSource('satnav-saved-road').serialize().data.features[0].geometry.coordinates.length") == 5
        page.get_by_role('button', name='Replay gate checks').tap()
        expect(page.locator('#satnav-gate-actions output')).to_have_text(
            '8 m beside gate → Road · Through gate → Field · Uncertain crossing → Road')
        assert page.evaluate('window.__lineGpsTest.records.starts') == []

        start.tap()
        for x in (-20, -8, 0, 8, 20):
            emit(page, x, -8)
            expect(guide).to_contain_text('Road · Pilot gate')
            if x == 0:
                expect(guide).to_contain_text('8 m to entrance')
                expect(manual).to_have_text('Start field leg')
        controls = page.locator('#gridatlas-dash-toggle')
        controls.tap()
        layer = page.locator('#fs-curtain input[data-layer-id="400"]')
        initial_layer = layer.is_checked()
        layer.tap()
        assert layer.is_checked() != initial_layer
        layer.tap()
        controls.tap()
        page.locator('#satnav-location').tap()
        expect(guide).to_contain_text('Road · Pilot gate')
        assert page.evaluate('window.__lineGpsTest.records.starts') == [1]
        stop.tap()
        expect(guide).to_have_text('Walk stopped')

        # Starting the road leg while GPS is already on must reuse that watch.
        page.locator('#satnav-location').tap()
        emit(page, 0, -20)
        start.tap()
        emit(page, 0, -12)
        before = page.evaluate("""() => {
          const m=window.__GRIDATLAS_V9_MAP__; window.originalGateMap=m;
          window.originalGatePosition=m.getSource('gridatlas-satnav-position');
          return m.getZoom();
        }""")
        emit(page, 0, 0)
        expect(guide).to_contain_text('Road · Pilot gate')
        emit(page, 0, 12)
        expect(guide).to_contain_text('Field · Straight line · Turning pin')
        expect(guide).to_contain_text('48 m remaining')
        emit(page, 0, 30)
        expect(guide).to_contain_text('Pilot asset')
        emit(page, 30, 30)
        expect(guide).to_contain_text('Arrived at Pilot asset')
        assert page.evaluate("""() => {
          const m=window.__GRIDATLAS_V9_MAP__;
          return m===window.originalGateMap && window.originalGatePosition===m.getSource('gridatlas-satnav-position')
            && m.getPaintProperty('gridatlas-satnav-position-gps','circle-color')==='#ffdf61';
        }""")
        assert abs(page.evaluate(MAP + '.getZoom()') - before) < 1e-5
        assert HELPERS['pins'](page, 3) == initial
        stop.tap()

        start.tap()
        emit(page, 0, -12)
        emit(page, 0, 0, 9)
        emit(page, 0, 12)
        expect(guide).to_contain_text('Road · Pilot gate')
        expect(page.locator('#satnav-gate-actions')).to_contain_text('Entrance nearby · Start field leg')
        manual.tap()
        expect(guide).to_contain_text('Field · Straight line')
        assert HELPERS['pins'](page, 3) == initial
        stop.tap()
        page.evaluate('at => window.__waypointSample(at,0,0)', GATE)
        expect(guide).to_have_text('Walk stopped')
        HELPERS['measured'](page, None)
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1,2,3], 'stops':[1,2,3]}

        page.locator('#satnav-walk-mode').select_option('direct')
        expect(page.locator('#satnav-gate-actions')).to_be_hidden()
        start.tap()
        emit(page, 0, -12)
        expect(guide).to_contain_text('Direct to pin')
        stop.tap()
        print(f'{engine} {width}×{height} · roadside, confirmed, ambiguous, Layers, marker, zoom, original TO, Stop and direct walk passed', flush=True)


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=ROOT))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = os.environ.get('GATE_TEST_URL', f'http://127.0.0.1:{server.server_port}{PILOT}')
        with sync_playwright() as pw:
            for engine in os.environ.get('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
                options = {}
                if engine == 'chromium':
                    options['args'] = ['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']
                    if os.environ.get('CHROMIUM_PATH'):
                        options['executable_path'] = os.environ['CHROMIUM_PATH']
                with getattr(pw, engine).launch(**options) as browser:
                    print(f'{engine} {browser.version}', flush=True)
                    check_baseline(browser, engine, f'http://127.0.0.1:{server.server_port}/atlas/v/satnav-walk-202611281345/')
                    for size in ((390,664), (664,390)):
                        check(browser, engine, *size, url)
                    check(browser, engine, 390, 664, url, broken_road=True)
    finally:
        server.shutdown()
        server.server_close()
