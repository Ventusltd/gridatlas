"""Load two jobs through the phone UI and replay a visit to the second entrance."""
import functools
import json
import math
import os
import threading
from copy import deepcopy
from http.server import ThreadingHTTPServer
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
GATE = run_path(str(HERE.parent / 'browser.py'))
HELPERS = GATE['HELPERS']
ENTRY = '/atlas/v/satnav-road-to-field-202611281725/'
JOB = json.loads((HERE / 'south-meadow-fictional.json').read_text())


def load(page, doc):
    layout = page.locator('#satnav-layout')
    if layout.get_attribute('open') is None:
        layout.locator('summary').tap()
    with page.expect_file_chooser() as opened:
        layout.get_by_role('button', name='Import layout or job').tap()
    opened.value.set_files({'name': 'local-entrance.json', 'mimeType': 'application/json',
                            'buffer': json.dumps(doc).encode()})
    return layout.get_by_role('status')


def position(x, y):
    lng, lat = JOB['gate']['centre']
    return [lng + x / (111319.49 * math.cos(math.radians(lat))), lat + y / 111319.49]


def check(browser, width, height, url):
    with browser.new_context(viewport={'width':width, 'height':height}, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(HELPERS['GPS_SPY'])
        ctx.route('**/*', functools.partial(GATE['network'], host=urlsplit(url).hostname, broken_road=False))
        page = ctx.new_page()
        requests = []
        page.on('request', lambda request: requests.append((request.method, request.url)))
        page.goto(url, wait_until='commit')
        page.wait_for_function("document.querySelector('#satnav-compact')?.openSatnavGateJob && document.querySelector('#satnav-layout') && window.__GRIDATLAS_V9_MAP__?.getLayer('l-sat')", timeout=60000)
        mode = page.locator('#satnav-walk-mode')
        guide = page.locator('#satnav-walk-guidance')
        start = page.locator('#satnav-walk-start')
        stop = page.locator('#satnav-walk-stop')
        manual = page.locator('#satnav-start-field')
        layout = page.locator('#satnav-layout')
        mode.select_option('gate')
        expect(guide).to_contain_text('63 m saved driving route')
        initial = HELPERS['pins'](page, 3)
        saved_road = "window.__GRIDATLAS_V9_MAP__.getSource('satnav-saved-road').serialize().data.features"
        previous_road = page.evaluate(saved_road)
        expect(load(page, JOB)).to_contain_text('Meadow Gate · 12 m opening · Meadow pump')
        expect(mode).to_have_value('job')
        expect(page.locator('#satnav-to .satnav-job-name')).to_be_visible()
        expect(page.locator('#satnav-to .satnav-job-name')).to_have_text('Meadow pump')
        expect(page.locator('#satnav-from .satnav-job-name')).to_have_text('Meadow Gate')
        new_pins = HELPERS['pins'](page, 3, initial)
        coords = [JOB['gate']['centre']] + [p['coordinate'] for p in JOB['fieldPins']]
        assert [p['at'] for p in new_pins] == coords
        assert all(a['at'] != b['at'] for a, b in zip(initial, new_pins))
        new_road = page.evaluate(saved_road)
        assert new_road != previous_road and new_road[0]['geometry'] == JOB['savedRoad']['response']['routes'][0]['geometry']
        assert page.evaluate('''at => {
          const m=window.__GRIDATLAS_V9_MAP__, el=m.getCanvas(), r=el.getBoundingClientRect(), px=m.project(at);
          return document.elementFromPoint(px.x + r.left, px.y + r.top) === el;
        }''', JOB['gate']['centre'])
        expect(page.get_by_role('button', name='Replay gate checks')).to_be_hidden()
        invalid = deepcopy(JOB)
        del invalid['gate']['widthM']
        expect(load(page, invalid)).to_contain_text('measured opening width')
        with page.expect_file_chooser() as cancelled:
            layout.get_by_role('button', name='Import layout or job').tap()
        cancelled.value.set_files([])
        assert HELPERS['pins'](page, 3) == new_pins and page.evaluate(saved_road) == new_road
        expect(guide).to_contain_text('Road · Meadow Gate')
        assert page.evaluate('window.__lineGpsTest.records.starts') == []
        layout.locator('summary').tap()

        def emit(x, y, accuracy=3, age=0):
            HELPERS['emit_fix'](page, position(x, y), accuracy, age)
            if not age:
                HELPERS['measured'](page, position(x, y))

        start.tap()
        for x in (16, 0, -16):
            emit(x, 8)
            expect(guide).to_contain_text('Road · Meadow Gate')
            if x == 0:
                expect(guide).to_contain_text('0 m road remaining · 8 m to entrance')
        stop.tap()
        start.tap()
        emit(0, 12)
        emit(0, 0, 9)
        emit(0, -13)
        expect(guide).to_contain_text('Road · Meadow Gate')
        expect(page.locator('#satnav-gate-actions')).to_contain_text('Entrance nearby · Start field leg')
        stop.tap()
        start.tap()
        emit(0, 12)
        emit(0, 0)
        page.evaluate('''() => {
          for (const hidden of [true, false]) {
            Object.defineProperty(document, 'hidden', {configurable:true, value:hidden});
            document.dispatchEvent(new Event('visibilitychange'));
          }
          delete document.hidden;
        }''')
        emit(0, 0, age=20000)
        emit(0, -13)
        expect(guide).to_contain_text('Road · Meadow Gate')
        emit(0, 12)
        emit(0, 0)
        emit(0, -13)
        expect(guide).to_contain_text('Field · Straight line · Willow turn')
        expect(page.locator('#satnav-to .satnav-job-name')).to_have_text('Meadow pump')
        expect(page.locator('#satnav-gate-switch')).to_contain_text('Automatic switch')
        emit(0, -30)
        expect(guide).to_contain_text('Meadow pump')
        stop.tap()
        start.tap()
        emit(0, -13)
        expect(guide).to_contain_text('Road · Meadow Gate')
        stop.tap()
        for road, warning in [(None, 'Saved road unavailable for Meadow Gate'),
                              ({**JOB['savedRoad'], 'gateId':'wrong'}, 'Check the saved driving approach to Meadow Gate')]:
            expect(load(page, {**JOB, 'savedRoad':road})).to_contain_text(warning)
            assert page.evaluate(saved_road) == []
            assert HELPERS['pins'](page, 3) == new_pins
            layout.locator('summary').tap()
            manual.tap()
            emit(0, -13)
            expect(guide).to_contain_text('Field · Straight line · Willow turn')
            expect(page.locator('#satnav-gate-switch')).to_contain_text('Manual field start')
            stop.tap()
        survey = page.locator('#satnav-survey')
        survey.locator('summary').tap()
        survey.locator('[data-device]').fill('Replay handset')
        survey.locator('[data-browser]').fill('Replay engine')
        with page.expect_download() as exported:
            survey.get_by_role('button', name='Export GeoJSON').tap()
        evidence = json.loads(exported.value.path().read_bytes())['gateEvidence']
        assert evidence['generation'] == page.evaluate('window.__GRIDATLAS_ATLAS__.generation')
        assert evidence['device'] == 'Replay handset' and evidence['safariVersion'] == 'Replay engine'
        assert evidence['planned'][0]['gate']['widthM'] == 12
        assert evidence['planned'][0]['savedRoad'] == new_road[0]['geometry']
        assert len(evidence['walks']) == 6 and not evidence['truncated']
        switches = [[e['source'] for e in walk['events'] if e['event'] == 'field-switch'] for walk in evidence['walks']]
        assert switches == [[], [], ['automatic'], [], ['manual'], ['manual']], switches
        resumed = next(e for e in evidence['walks'][2]['events'] if e['event'] == 'page-visible')
        assert 'Road · Meadow Gate' in resumed['guidance'] and 'fresh GPS' in resumed['guidance']
        observations = [e for e in evidence['walks'][0]['events'] if e['event'] == 'observation' and e['measured']]
        assert len(observations) == 3
        assert all(e['leg'] == 'road' and e['target'] == 'Meadow Gate' and e['accuracyM'] == 3 for e in observations)
        assert round(observations[1]['roadRemainingM']) == 0 and round(observations[1]['entranceDistanceM']) == 8
        assert observations[1]['gapMs'] == observations[1]['fixTimeMs'] - observations[0]['fixTimeMs']
        assert evidence['planned'][0]['gate']['centre'] != observations[1]['measured']
        assert all(walk['events'][-1]['event'] == 'end' for walk in evidence['walks'])
        for walk in evidence['walks'][-2:]:
            assert any(e['event'] == 'start-on-foot' and e['source'] == 'manual' for e in walk['events'])
        records = page.evaluate('window.__lineGpsTest.records')
        assert records['starts'] == records['stops'] and len(records['starts']) == 6
        assert not any(method != 'GET' or 'Meadow' in path or 'south-opening' in path or 'local-entrance.json' in path
                       for method, path in requests)
        print(f'{browser.browser_type.name} {width}×{height}: opposite-side import, cancel, named targets, both distances, three gate cases, stale GPS, restart, field fallback and exported switch evidence passed', flush=True)


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(GATE['QuietHandler'], directory=GATE['ROOT'])) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_port}' + os.environ.get('SATNAV_JOB_ENTRY', ENTRY)
        with sync_playwright() as pw:
            for engine in os.environ.get('LINE_TEST_BROWSERS', 'chromium,webkit').split(','):
                options = {}
                if engine == 'chromium':
                    options['args'] = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader']
                    if os.environ.get('CHROMIUM_PATH'):
                        options['executable_path'] = os.environ['CHROMIUM_PATH']
                with getattr(pw, engine).launch(**options) as browser:
                    for size in ((390, 664), (664, 390)):
                        check(browser, *size, url)
        server.shutdown()
