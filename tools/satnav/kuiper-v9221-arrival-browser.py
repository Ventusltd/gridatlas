"""V9.221 composed-application walking and arrival verification (mandate section 7).
Simulated GPS and compass in the Chromium/WebKit engines; NOT physical iPhone evidence
and NOT acceptance.

Assertions are made on the RENDERED walk status (#satnav-walk-guidance) and the arrow
(#orient17a-arrow). panel.satnavOrientationTarget is read only as supporting evidence.
GPS timestamps are set explicitly (always <= Date.now(), increasing, within 10 s) so the
arrival rule (3 independent fixes spanning >= 2 s, gaps <= 2.5 s, distance + accuracy
<= 15 m, a repeated timestamp adds no evidence) is exercised deterministically.

Every scenario runs in every viewport. A failing scenario is recorded and the remaining
scenarios still run; the script exits non-zero if any scenario failed."""
import json
import math
import os
import re
import sys
from pathlib import Path
from runpy import run_path
from playwright.sync_api import Error as PlaywrightError, expect, sync_playwright

gps = run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
generation = os.environ.get('ORIENT_GENERATION', '202612041230')
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
START = [-.12, 51.5]
ARRIVED = 'Near last pin · verify position and access'
NOT_ARRIVED = 'Near last pin'
OVERCLAIM = re.compile(r'confirm|arrived|access (is )?(granted|verified|ok)|safe to enter', re.I)
INIT = """
(()=>{
  Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
  // Exact-timestamp delivery to the application's own watchPosition callbacks (wraps GPS_SPY).
  const g=navigator.geolocation,live=new Map();
  const watch=g.watchPosition.bind(g),clear=g.clearWatch.bind(g);
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition(ok,err,opt){const id=watch(ok,err,opt);live.set(id,ok);return id;},
    clearWatch(id){live.delete(id);return clear(id);}}});
  window.__arrival={emitAt(lon,lat,acc,ts){
    const t=ts==null?Date.now():ts;
    const r={coords:{longitude:lon,latitude:lat,accuracy:acc},timestamp:t};
    for(const ok of [...live.values()])ok(r);
    return t;}};
})();
"""
EMIT_HEADING = """h=>{const e=new Event('deviceorientation');
  Object.defineProperties(e,{webkitCompassHeading:{value:h},webkitCompassAccuracy:{value:3},beta:{value:0},gamma:{value:0}});
  window.dispatchEvent(e);}"""
HIDE = """()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));}"""
SHOW = """()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));return Date.now();}"""
SURVEY = "document.querySelector('#satnav-compact').satnavSurvey"


def offset(at, north_m, east_m):
    lat = at[1] + north_m / 111195.0
    lon = at[0] + east_m / (111195.0 * math.cos(math.radians(at[1])))
    return [lon, lat]


class HarnessTiming(Exception):
    """The runner was too slow to place timestamps as planned (not an app failure)."""


def run_context(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'scenarios': {}, 'failures': []}
    with browser.new_context(viewport={'width': width, 'height': height}, has_touch=True) as ctx:
        ctx.add_init_script(gps)
        ctx.add_init_script(INIT)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function("()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-mode')&&document.querySelector('#field-compass-toggle')", timeout=120000)
        if not page.locator('#satnav-compact').is_visible():
            page.locator('#satnav-toggle').tap()
        page.locator('#satnav-walk-mode').select_option('direct')
        msg = page.locator('#satnav-walk-guidance')
        arrow = page.locator('#orient17a-arrow')
        compass = page.locator('#field-compass-toggle')
        start_btn = page.locator('#satnav-walk-start')
        stop_btn = page.locator('#satnav-walk-stop')
        st = {'floor': 0, 'checks': []}

        def now():
            return page.evaluate('()=>Date.now()')

        def emit(pt, acc=3, ts=None, track=True):
            t = page.evaluate('a=>window.__arrival.emitAt(a.p[0],a.p[1],a.acc,a.ts)', {'p': pt, 'acc': acc, 'ts': ts})
            if track:
                st['floor'] = max(st['floor'], t)
            return t

        def ensure(span_ms):
            # Bounded wait so that timestamps up to span_ms in the past are newer than any earlier fix or plan change.
            delta = st['floor'] + span_ms + 60 - now()
            if delta > 6000:
                raise HarnessTiming(('ensure', delta))
            if delta > 0:
                page.wait_for_timeout(delta)
            return now()

        def text():
            return msg.text_content() or ''

        def target():
            return page.evaluate("()=>document.querySelector('#satnav-compact').satnavOrientationTarget??null")

        def same(a, b):
            return a is not None and b is not None and all(abs(x - y) < 1e-9 for x, y in zip(a, b))

        def check(name, cond, detail=None):
            st['checks'].append(name)
            assert cond, (name, detail if detail is not None else text())

        def wait_text(sub, timeout=4000):
            expect(msg).to_contain_text(sub, timeout=timeout)

        def hold(sub, name, ms=1100):
            # Give async rendering (walk 1 Hz interval, compass 250 ms) its chance to (wrongly) arrive.
            page.wait_for_timeout(ms)
            t = text()
            check(name, sub in t and NOT_ARRIVED not in t, t)

        def arrow_visible(h=0, limit=20):
            for _ in range(limit):
                page.evaluate(EMIT_HEADING, h)
                page.wait_for_timeout(110)
                if arrow.is_visible():
                    return True
            return False

        def arrived_state(name):
            wait_text(ARRIVED)
            t = text()
            check(f'{name}: arrival says verify position and access', 'verify position and access' in t, t)
            check(f'{name}: no claim of confirmed access', not OVERCLAIM.search(t), t)
            check(f'{name}: no orientation target after arrival', target() is None, target())
            for _ in range(3):
                page.evaluate(EMIT_HEADING, 0)
                page.wait_for_timeout(110)
            expect(arrow).to_be_hidden(timeout=2000)

        def arrive(pt, acc=3):
            n = ensure(2300)
            for dt in (-2200, -1100, 0):
                emit(pt, acc, n + dt)

        def begin(points, at):
            if stop_btn.is_visible():
                stop_btn.tap()
                expect(start_btn).to_be_visible()
            page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", points)
            start_btn.tap()
            expect(stop_btn).to_be_visible()
            emit(at)
            if compass.get_attribute('aria-pressed') != 'true':
                compass.tap()
                expect(compass).to_have_attribute('aria-pressed', 'true')
            page.wait_for_timeout(60)
            emit(at)
            st['floor'] = max(st['floor'], now())

        # 1. Single destination: approach, independent fixes, repeated timestamps, wording.
        def single():
            dest = offset(START, 150, 0)
            begin([START, dest], offset(dest, -150, 0))
            wait_text('straight to destination')
            check('single: target is the destination', same(target(), dest), target())
            check('single: arrow visible on approach (facing the destination)', arrow_visible(0))
            last = None
            for d in (100, 50, 25):
                emit(offset(dest, -d, 0))
                expect(msg).to_contain_text(re.compile(r'\d+ m straight to destination'))
                m = int(re.search(r'(\d+) m straight to destination', text()).group(1))
                check(f'single: approach {d} m rendered', abs(m - d) <= 3 and (last is None or m < last), (d, m))
                last = m
            near = offset(dest, -5, 0)  # 5 m + 3 m accuracy <= 15 m
            emit(near)
            hold('5 m straight to destination', 'single: one in-radius fix does not arrive')
            n = ensure(1500)
            for dt in (-1400, -700, 0):
                emit(near, 3, n + dt)
            hold('straight to destination', 'single: three fixes spanning 1.4 s do not arrive')
            emit(offset(dest, -40, 0))  # leaves the radius: the evidence run ends
            wait_text('40 m straight to destination')
            n = ensure(3100)
            emit(near, 3, n - 3000)
            t2 = emit(near, 3, n - 900)
            for _ in range(3):  # same measurement re-delivered and re-dispatched (repaints)
                emit(near, 3, t2, track=False)
                page.evaluate("()=>{const p=document.querySelector('#satnav-compact');p.dispatchEvent(new CustomEvent('satnav:fix',{detail:p.satnavSurvey.getFix()}));}")
            hold('5 m straight to destination', 'single: repeated timestamp adds no evidence (2 distinct fixes spanning 2.1 s)')
            check('single: fix still current', page.evaluate(f"()=>{SURVEY}.getFix()?.timestampMs") == t2)
            emit(near, 3, n + 200)  # third independent fix: span 3.2 s, gap 1.1 s
            arrived_state('single')

        # 2. Poor GPS at the destination never arrives; a poor fix interrupts the run.
        def poor():
            dest = offset(START, 0, 120)
            begin([START, dest], offset(dest, 0, -60))
            wait_text('straight to destination')
            for acc in (20, 30):  # usable for guidance but distance + accuracy > 15 m
                n = ensure(2500)
                for dt in (-2400, -1600, -800, 0):
                    emit(dest, acc, n + dt)
                hold('straight to destination', f'poor: accuracy {acc} m at the destination does not arrive')
            for acc in (40, 75):
                n = ensure(2500)
                for dt in (-2400, -1600, -800, 0):
                    emit(dest, acc, n + dt)
                hold('Waiting for more accurate GPS', f'poor: accuracy {acc} m shows waiting for accurate GPS')
                check(f'poor: no target at accuracy {acc} m', target() is None, target())
            n = ensure(2500)
            emit(dest, 3, n - 2400)
            emit(dest, 3, n - 1600)
            emit(dest, 40, n - 800)
            emit(dest, 3, n)
            hold('straight to destination', 'poor: a poor fix interrupts the arrival evidence')
            arrive(dest)  # supporting: accurate fixes then arrive, so the gate is not simply stuck
            arrived_state('poor (accurate fixes afterwards)')

        # 3. Ordered waypoints advance only on arrival evidence at each one.
        def ordered():
            a = offset(START, 100, 0)
            b = offset(a, 0, 100)
            c = offset(b, 100, 0)
            begin([START, a, b, c], offset(START, 5, 0))
            wait_text('Waypoint 1 of 3')
            check('ordered: first target A', same(target(), a), target())
            arrive(b)  # skipping ahead to B is not arrival at A
            hold('Waypoint 1 of 3', 'ordered: evidence at B does not visit A')
            check('ordered: target still A', same(target(), a), target())
            n = ensure(1200)
            emit(a, 3, n - 1100)
            emit(a, 3, n)
            hold('Waypoint 1 of 3', 'ordered: two fixes at A do not advance')
            emit(a, 3, n + 1100)  # third fix, span 2.2 s
            wait_text('Waypoint 2 of 3')
            check('ordered: target advances to B', same(target(), b), target())
            arrive(b)
            wait_text('Waypoint 3 of 3')
            check('ordered: target advances to C', same(target(), c), target())
            arrive(c)
            arrived_state('ordered')

        # 4. Explicit return journey: the final leg targets FROM.
        def loop():
            a = offset(START, 80, 0)
            b = offset(a, 0, 80)
            begin([START, a, b], offset(START, 5, 0))
            wait_text('Waypoint 1 of 2')
            check('loop: setClosedLoop(true) accepted', page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)") is True)
            emit(offset(START, 5, 0))
            page.wait_for_timeout(300)
            log['setClosedLoop_api_reflected_in_walk'] = 'Waypoint 1 of 3' in text()
            # The user control (Field survey > Close perimeter) calls setClosedLoop(true) and is
            # the walk cartridge's source of truth for the return leg.
            page.locator('#satnav-survey > summary').click()
            if generation >= '202612041435':
                # V9.222: the camera's closed loop is authoritative; walk and control must follow the API.
                check('loop: walk follows setClosedLoop(true)', log['setClosedLoop_api_reflected_in_walk'], text())
            else:
                page.locator('#satnav-survey [data-loop]').click()
            expect(page.locator('#satnav-survey [data-loop]')).to_have_attribute('aria-pressed', 'true')
            emit(offset(START, 5, 0))
            wait_text('Waypoint 1 of 3')
            arrive(a)
            wait_text('Waypoint 2 of 3')
            check('loop: target B', same(target(), b), target())
            arrive(b)
            wait_text('Waypoint 3 of 3')
            check('loop: return leg targets FROM', same(target(), START), target())
            arrive(START)
            arrived_state('loop')
            page.locator('#satnav-survey [data-loop]').click()  # reopen for later scenarios
            expect(page.locator('#satnav-survey [data-loop]')).to_have_attribute('aria-pressed', 'false')
            page.locator('#satnav-survey > summary').click()

        # 5. Editing a future waypoint keeps progress; changing the active one discards old evidence.
        def edit():
            a = offset(START, 100, 0)
            b = offset(a, 0, 100)
            c = offset(b, 100, 0)
            begin([START, a, b, c], offset(START, 5, 0))
            wait_text('Waypoint 1 of 3')
            arrive(a)
            wait_text('Waypoint 2 of 3')
            c2 = offset(c, 0, 50)
            check('edit: future TO moved', page.evaluate(f"p=>{SURVEY}.setDestination(p)", c2) is True)
            st['floor'] = max(st['floor'], now())
            emit(offset(a, 0, 30))
            hold('Waypoint 2 of 3', 'edit: completed progress preserved after editing a future waypoint')
            check('edit: active target still B', same(target(), b), target())
            arrive(b)
            wait_text('Waypoint 3 of 3')
            check('edit: final target is the edited TO', same(target(), c2), target())
            n = ensure(1300)
            emit(c2, 3, n - 1200)  # two in-radius fixes for the old active destination
            emit(c2, 3, n - 100)
            hold('Waypoint 3 of 3', 'edit: two fixes do not arrive')
            c3 = offset(c2, 4, 0)  # the same position is also within 15 m of the new destination
            e = page.evaluate(f"p=>{{const ok={SURVEY}.setDestination(p);return ok?Date.now():null}}", c3)
            check('edit: active destination moved', e is not None)
            st['floor'] = max(st['floor'], e)
            if e - n > 1500:
                raise HarnessTiming(('edit', e - n))
            t3 = e + 900  # with the obsolete evidence this would be 3 fixes spanning >= 2.1 s
            page.wait_for_timeout(max(0, t3 - now() + 30))
            emit(c2, 3, t3)
            hold('Waypoint 3 of 3', 'edit: pre-change fixes cannot complete the changed active destination')
            check('edit: target is the new active destination', same(target(), c3), target())
            arrive(c2)
            arrived_state('edit (fresh evidence after the change)')

        # 6. Suspension: pre-suspension fixes cannot establish arrival; fresh ones can.
        def suspend():
            dest = offset(START, 120, 0)
            near = offset(dest, -5, 0)
            begin([START, dest], offset(dest, -60, 0))
            wait_text('straight to destination')
            n = ensure(1600)
            emit(near, 3, n - 1500)
            emit(near, 3, n - 400)
            hold('straight to destination', 'suspend: two fixes do not arrive')
            page.evaluate(HIDE)
            wait_text('Guidance suspended')
            expect(arrow).to_be_hidden()
            emit(near)  # delivered while hidden
            r = page.evaluate(SHOW)
            st['floor'] = max(st['floor'], r)
            emit(near, 3, n - 300, track=False)  # late delivery of a pre-suspension measurement
            wait_text('Waiting for a fresh GPS fix')
            check('suspend: no target from a pre-suspension fix', target() is None, target())
            ts = max(r + 1, n + 700)
            if ts > n + 2000:
                raise HarnessTiming(('suspend', r - n))
            page.wait_for_timeout(max(0, ts - now() + 30))
            emit(near, 3, ts)  # with pre-suspension evidence this would be 3 fixes spanning >= 2.2 s
            hold('straight to destination', 'suspend: pre-suspension fixes cannot establish arrival')
            page.wait_for_timeout(max(0, ts + 2200 - now() + 30))
            emit(near, 3, ts + 1100)
            emit(near, 3, ts + 2200)
            arrived_state('suspend (fresh fixes after resume)')

        for name, fn in [('1 single destination', single), ('2 poor GPS', poor), ('3 ordered waypoints', ordered),
                         ('4 return journey', loop), ('5 edit mid-journey', edit), ('6 suspend/resume', suspend)]:
            st['checks'] = []
            try:
                fn()
                log['scenarios'][name] = {'ok': True, 'checks': len(st['checks'])}
            except (AssertionError, PlaywrightError, HarnessTiming) as exc:
                detail = f'{type(exc).__name__}: {str(exc)[:600]}'
                log['scenarios'][name] = {'ok': False, 'error': detail, 'status_text': text(), 'checks_passed': st['checks']}
                log['failures'].append(name)
        if errors:
            log['failures'].append('page errors')
            log['page_errors'] = errors[:5]
    return log


with sync_playwright() as p:
    browser = getattr(p, os.environ['ORIENT_BROWSER']).launch()
    results = [run_context(browser, w, h) for w, h in [(390, 844), (844, 390), (1366, 768), (1920, 1080)]]
    browser.close()
for r in results:
    print('KUIPER V9.221 arrival verification', os.environ['ORIENT_BROWSER'], generation, json.dumps(r), flush=True)
failed = [(r['viewport'], f) for r in results for f in r['failures']]
if failed:
    print('KUIPER arrival verification FAIL', os.environ['ORIENT_BROWSER'], generation, json.dumps(failed), flush=True)
    sys.exit(1)
print('KUIPER arrival verification PASS', os.environ['ORIENT_BROWSER'], generation, 'viewports', len(results), flush=True)
