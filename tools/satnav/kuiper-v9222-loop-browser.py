"""V9.222 return-to-start: one authoritative closed-loop setting in the composed application.
Simulated GPS/compass in Chromium/WebKit; NOT physical iPhone evidence and NOT acceptance.

Invariant checked after every action: the camera's isClosedLoop(), the Field survey control
(aria-pressed) and the walk's rendered leg count ("Waypoint i of N") agree, where
N = pins - 1 + (1 if closed else 0).

With KUIPER_EXPECT_DEFECT=1 (run against V9.221) the script must observe the defect: a direct
setClosedLoop(true) is not reflected by the control or the walk, and exits non-zero otherwise."""
import json
import math
import os
import re
import sys
from pathlib import Path
from runpy import run_path
from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

gps = run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
generation = os.environ.get('ORIENT_GENERATION', '202612041435')
expect_defect = os.environ.get('KUIPER_EXPECT_DEFECT') == '1'
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
START = [-.12, 51.5]
ARRIVED = 'Near last pin · verify position and access'
SURVEY = "document.querySelector('#satnav-compact').satnavSurvey"
INIT = """
(()=>{
  Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
  const g=navigator.geolocation,live=new Map();
  const watch=g.watchPosition.bind(g),clear=g.clearWatch.bind(g);
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition(ok,err,opt){const id=watch(ok,err,opt);live.set(id,ok);return id;},
    clearWatch(id){live.delete(id);return clear(id);}}});
  window.__loop={emitAt(lon,lat,acc,ts){const t=ts==null?Date.now():ts;
    for(const ok of [...live.values()])ok({coords:{longitude:lon,latitude:lat,accuracy:acc},timestamp:t});return t;}};
})();
"""


def offset(at, north_m, east_m):
    return [at[0] + east_m / (111195.0 * math.cos(math.radians(at[1]))), at[1] + north_m / 111195.0]


def run_context(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'scenarios': {}, 'failures': []}
    with browser.new_context(viewport={'width': width, 'height': height}, has_touch=True) as ctx:
        ctx.add_init_script(gps)
        ctx.add_init_script(INIT)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function("()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-mode')&&document.querySelector('#satnav-survey [data-loop]')", timeout=120000)
        if not page.locator('#satnav-compact').is_visible():
            page.locator('#satnav-toggle').tap()
        page.locator('#satnav-walk-mode').select_option('direct')
        msg = page.locator('#satnav-walk-guidance')
        control = page.locator('#satnav-survey [data-loop]')
        start_btn, stop_btn = page.locator('#satnav-walk-start'), page.locator('#satnav-walk-stop')
        st = {'floor': 0, 'checks': []}

        def now():
            return page.evaluate('()=>Date.now()')

        def emit(pt, acc=3, ts=None):
            t = page.evaluate('a=>window.__loop.emitAt(a.p[0],a.p[1],a.acc,a.ts)', {'p': pt, 'acc': acc, 'ts': ts})
            st['floor'] = max(st['floor'], t)
            return t

        def text():
            return msg.text_content() or ''

        def target():
            return page.evaluate("()=>document.querySelector('#satnav-compact').satnavOrientationTarget??null")

        def same(a, b):
            return a is not None and b is not None and all(abs(x - y) < 1e-9 for x, y in zip(a, b))

        def check(name, cond, detail=None):
            st['checks'].append(name)
            assert cond, (name, detail if detail is not None else text())

        def closed():
            return page.evaluate(f"()=>{SURVEY}.isClosedLoop?.() ?? null")

        def open_survey():
            if not control.is_visible():
                page.locator('#satnav-survey > summary').click()
                expect(control).to_be_visible()

        def agree(name, pins, at, index=1):
            # Let the walk re-render from a fresh fix, then compare all three views.
            emit(at)
            c = closed()
            want = f'Waypoint {index} of {pins - 1 + (1 if c else 0)}'
            expect(msg).to_contain_text(want, timeout=4000)
            check(f'{name}: control mirrors isClosedLoop={c}', control.get_attribute('aria-pressed') == ('true' if c else 'false'),
                  control.get_attribute('aria-pressed'))
            check(f'{name}: walk legs match ({want})', want in text())
            return c

        def ensure(span_ms):
            delta = st['floor'] + span_ms + 60 - now()
            assert delta <= 6000, ('harness timing', delta)
            if delta > 0:
                page.wait_for_timeout(delta)
            return now()

        def arrive(pt):
            n = ensure(2300)
            for dt in (-2200, -1100, 0):
                emit(pt, 3, n + dt)

        def begin(points, at):
            if stop_btn.is_visible():
                stop_btn.tap()
                expect(start_btn).to_be_visible()
            if closed():
                page.evaluate(f"()=>{SURVEY}.setClosedLoop(false)")
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", points)
            start_btn.tap()
            expect(stop_btn).to_be_visible()
            emit(at)
            page.wait_for_timeout(60)
            emit(at)

        a, b = offset(START, 80, 0), offset(START, 80, 80)
        near = offset(START, 5, 0)

        def api():
            begin([START, a, b], near)
            open_survey()
            emit(near)
            expect(msg).to_contain_text('Waypoint 1 of 2', timeout=4000)
            check('api: control initially open', control.get_attribute('aria-pressed') == 'false')
            check('api: setClosedLoop(true) accepted', page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)") is True)
            # Observable defect on V9.221: the accepted setting reached neither the walk nor the control.
            emit(near)
            expect(msg).to_contain_text('Waypoint 1 of 3', timeout=4000)
            check('api: control shows the accepted setting', control.get_attribute('aria-pressed') == 'true')
            check('api: isClosedLoop true', closed() is True)
            agree('api on', 3, near)
            check('api: setClosedLoop(false) accepted', page.evaluate(f"()=>{SURVEY}.setClosedLoop(false)") is True)
            check('api: back to open', agree('api off', 3, near) is False)

        def user():
            begin([START, a, b], near)
            open_survey()
            control.click()
            check('user: control closes the loop', closed() is True)
            agree('user on', 3, near)
            control.click()
            check('user: control reopens the loop', closed() is False)
            agree('user off', 3, near)

        def edit():
            begin([START, a, b], near)
            page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)")
            agree('edit start', 3, near)
            arrive(a)
            expect(msg).to_contain_text('Waypoint 2 of 3')
            b2 = offset(b, 0, 40)
            check('edit: future TO moved', page.evaluate(f"p=>{SURVEY}.setDestination(p)", b2) is True)
            st['floor'] = max(st['floor'], now())
            check('edit: loop survives editing', agree('edit after move', 3, offset(a, 0, 20), index=2) is True)
            check('edit: completed waypoint stays completed', same(target(), b2), target())
            arrive(b2)
            expect(msg).to_contain_text('Waypoint 3 of 3')
            check('edit: final leg targets the original FROM', same(target(), START), target())
            arrive(START)
            expect(msg).to_contain_text(ARRIVED, timeout=4000)

        def replace():
            begin([START, a, b], near)
            page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)")
            agree('replace start', 3, near)
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", [START, a])
            emit(near)
            check('replace: two-pin plan cannot loop', closed() is False)
            expect(msg).to_contain_text('straight to destination')
            check('replace: control open', control.get_attribute('aria-pressed') == 'false')
            check('replace: target is the last pin, no return leg', same(target(), a), target())
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", [START, a, b])
            check('replace: no loop silently reintroduced', agree('replace 3 pins', 3, near) is False)

        def restore():
            begin([START, a, b], near)
            area = page.locator('#satnav-field-tools details', has_text='Offline plan')
            if not area.locator('button', has_text='Save plan').is_visible():
                area.locator('summary').click()
            area.locator('button', has_text='Save plan').click()
            expect(area.locator('[role="status"]')).to_contain_text('Saved', timeout=8000)
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", [START, offset(START, -60, 0)])
            page.evaluate(f"()=>{SURVEY}.setClosedLoop(false)")
            area.locator('button', has_text='Use saved plan').click()
            expect(area.locator('[role="status"]')).to_contain_text('Saved plan loaded', timeout=8000)
            check('restore: three pins restored', len(page.evaluate(f"()=>{SURVEY}.getPins()")) == 3)
            check('restore: closed loop not invented by restore', agree('restore off', 3, near) is False)
            page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)")
            area.locator('button', has_text='Use saved plan').click()
            expect(area.locator('[role="status"]')).to_contain_text('Saved plan loaded', timeout=8000)
            check('restore: loop setting kept and shown', agree('restore on', 3, near) is True)

        def disabled():
            begin([START, a, b], near)
            agree('disabled start', 3, near)
            arrive(a)
            expect(msg).to_contain_text('Waypoint 2 of 2')
            arrive(b)
            expect(msg).to_contain_text(ARRIVED, timeout=4000)
            check('disabled: no return leg after the last pin', target() is None, target())

        scenarios = [('A direct API', api), ('B user control', user), ('C waypoint edit', edit),
                     ('D route replacement', replace), ('E saved-plan restore', restore), ('F loop disabled', disabled)]
        if expect_defect:
            scenarios = scenarios[:1]
        for name, fn in scenarios:
            st['checks'] = []
            try:
                fn()
                log['scenarios'][name] = {'ok': True, 'checks': len(st['checks'])}
            except (AssertionError, PlaywrightError) as exc:
                log['scenarios'][name] = {'ok': False, 'error': f'{type(exc).__name__}: {str(exc)[:600]}',
                                          'status_text': text(), 'checks_passed': st['checks']}
                log['failures'].append(name)
        if errors:
            log['failures'].append('page errors')
            log['page_errors'] = errors[:5]
    return log


with sync_playwright() as p:
    browser = getattr(p, os.environ['ORIENT_BROWSER']).launch()
    sizes = [(390, 844), (844, 390), (1366, 768), (1920, 1080)]
    results = [run_context(browser, w, h) for w, h in (sizes[:1] if expect_defect else sizes)]
    browser.close()
for r in results:
    print('KUIPER V9.222 return-to-start', os.environ['ORIENT_BROWSER'], generation, json.dumps(r), flush=True)
failed = [(r['viewport'], f) for r in results for f in r['failures']]
if expect_defect:
    if failed and all(f == 'A direct API' for _, f in failed):
        print('KUIPER return-to-start defect reproduced', os.environ['ORIENT_BROWSER'], generation, flush=True)
        sys.exit(0)
    print('KUIPER return-to-start defect NOT reproduced', os.environ['ORIENT_BROWSER'], generation, json.dumps(failed), flush=True)
    sys.exit(1)
if failed:
    print('KUIPER return-to-start FAIL', os.environ['ORIENT_BROWSER'], generation, json.dumps(failed), flush=True)
    sys.exit(1)
print('KUIPER return-to-start PASS', os.environ['ORIENT_BROWSER'], generation, 'viewports', len(results), flush=True)
