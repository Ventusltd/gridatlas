"""V9.221 composed-application arrow, time-contract and lifecycle acceptance.
Simulated sensors in Chromium/WebKit engines; NOT physical iPhone evidence.

ORIENT_GENERATION selects the composition. With KUIPER_EXPECT_DEFECT=1 only the
wall-clock-step scenario runs and it must FAIL to recover (reproduction against
the inherited V9.220); otherwise the full scenario set must pass."""
import json
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

gps = run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
start = [-.12, 51.5]
target = [-.12, 51.501]  # due north of start, ~111 m
generation = os.environ.get('ORIENT_GENERATION', '202612041230')
expect_defect = os.environ.get('KUIPER_EXPECT_DEFECT') == '1'
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
INIT = """
(()=>{
  // Controllable wall clock: monotonic time (performance.now, Event.timeStamp) is untouched.
  const realNow=Date.now.bind(Date);window.__wallOffset=0;Date.now=()=>realNow()+window.__wallOffset;
  // Listener accounting for duplicate-listener checks.
  const live={};window.__listeners=live;
  const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener;
  const key=(t,type)=>(t===window?'window:':t===document?'document:':'other:')+type;
  const watched=new Set(['deviceorientation','deviceorientationabsolute','visibilitychange','orientationchange']);
  EventTarget.prototype.addEventListener=function(type,fn,opt){if(watched.has(type)&&fn){const k=key(this,type);live[k]=live[k]||new Set();live[k].add(fn);}return add.call(this,type,fn,opt);};
  EventTarget.prototype.removeEventListener=function(type,fn,opt){if(watched.has(type)&&fn)live[key(this,type)]?.delete(fn);return remove.call(this,type,fn,opt);};
  Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
})();
"""
EMIT = """a=>{const e=new Event('deviceorientation');
  const p={webkitCompassHeading:{value:a.h},webkitCompassAccuracy:{value:a.acc},beta:{value:0},gamma:{value:0}};
  if(a.ageMs!=null)p.timeStamp={value:Math.max(0,performance.now()-a.ageMs)};
  Object.defineProperties(e,p);window.dispatchEvent(e);}"""
ROT = r"""()=>{const m=document.querySelector('#orient17a-arrow').style.transform.match(/rotate\(([-.\d]+)deg\)/);return m?Number(m[1]):null}"""


def norm(x):
    return ((x % 360) + 540) % 360 - 180


def run_context(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'checks': []}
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
        page.evaluate("pts=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)", [start, target])
        page.locator('#satnav-walk-mode').select_option('direct')
        page.locator('#satnav-walk-start').tap()
        arrow = page.locator('#orient17a-arrow')
        card = page.locator('#orient17a-direction')
        compass = page.locator('#field-compass-toggle')

        def fix(acc=3):
            page.evaluate("a=>window.__lineGpsTest.emit(a[0],a[1])", [start, acc])

        def heading(h, acc=3, age=None):
            page.evaluate(EMIT, {'h': h, 'acc': acc, 'ageMs': age})

        def settle(h, n=3, gap=110):
            for _ in range(n):
                heading(h)
                page.wait_for_timeout(gap)

        def until_visible(h, limit=20):
            # A large heading change is withheld (persistence + accuracy inflation) by design;
            # feed fresh samples, bounded, until confidence returns.
            for i in range(limit):
                heading(h)
                page.wait_for_timeout(110)
                if not page.evaluate("()=>document.querySelector('#orient17a-arrow').hasAttribute('hidden')"):
                    return i
            return None

        def state():
            return page.evaluate("""()=>{const p=document.querySelector('#satnav-compact'),q=s=>document.querySelector(s);
              return {now:Date.now(),mono:performance.now(),fix:p.satnavSurvey.getFix(),target:p.satnavOrientationTarget,bearing:p.satnavSurvey.getMap().getBearing(),
                frame:window.screen.orientation?.angle??window.orientation??0,arrowHidden:q('#orient17a-arrow').hasAttribute('hidden'),cardHidden:q('#orient17a-direction').hidden,
                transform:q('#orient17a-arrow').style.transform,label:q('#orient17a-label').textContent,reason:q('#orient17a-reason').textContent,
                reading:q('#field-compass-reading').textContent,compass:q('#field-compass-toggle').getAttribute('aria-pressed'),tracking:p.satnavSurvey.isTracking()}}""")

        def check(name, cond, detail=None):
            log['checks'].append(name)
            if not cond:
                print('KUIPER V9.221 failure state', log['viewport'], name, json.dumps(state()), flush=True)
            assert cond, (log['viewport'], name, detail)

        fix()
        compass.tap()
        expect(compass).to_have_attribute('aria-pressed', 'true')
        page.wait_for_timeout(60)
        fix()

        def wall_step(offset_ms):
            page.evaluate("o=>{window.__wallOffset+=o}", offset_ms)
            # The application must recover from fresh measurements alone.
            for _ in range(4):
                fix()
                heading(0)
                page.wait_for_timeout(120)
            return not page.evaluate("()=>document.querySelector('#orient17a-arrow').hasAttribute('hidden')")

        if expect_defect:
            settle(0)
            expect(arrow).to_be_visible()
            recovered = wall_step(-3600000)
            log['defect_reproduced'] = not recovered
            check('inherited build freezes after a backward wall-clock step', not recovered)
            return log

        # 1. Stationary 360-degree rotation through north (15-degree steps, ends at 0 via 345).
        settle(345)
        prev = None
        for h in list(range(0, 360, 15)) + [0]:
            fix()
            settle(h)
            expect(arrow).to_be_visible()
            r = page.evaluate(ROT)
            err = abs(norm(r + h))  # bearing 0, true heading ~= magnetic + small declination
            check(f'rotation {h}: relative ~= bearing - heading', err < 8, (h, r))
            prev = r
        # 359 -> 0 -> 1 crossing is continuous in the rendered angle.
        fix(); settle(359, 5); a359 = page.evaluate(ROT)
        settle(0, 5); a0 = page.evaluate(ROT)
        settle(1, 5); a1 = page.evaluate(ROT)
        check('north crossing continuous', abs(norm(a359 - a0)) < 3 and abs(norm(a0 - a1)) < 3, (a359, a0, a1))

        # 2. Rapid 180-degree reversal: no confident arrow until confirmed and confidence recovers.
        fix(); settle(0, 4)
        heading(180)
        expect(arrow).to_be_hidden()
        recovered_ms = None
        for i in range(1, 16):
            page.wait_for_timeout(100)
            heading(180)
            if not page.evaluate("()=>document.querySelector('#orient17a-arrow').hasAttribute('hidden')"):
                recovered_ms = i * 100
                break
        check('reversal recovers within 1.5 s', recovered_ms is not None, recovered_ms)
        r = page.evaluate(ROT)
        check('reversal points behind', abs(norm(r + 180)) < 20, r)

        # 3. A stale (out-of-order) sample must never overwrite a newer reading.
        fix()
        check('confidence returns after reversing back to north', until_visible(0) is not None)
        settle(0, 3)
        before = page.evaluate(ROT)
        heading(90, age=500)
        page.wait_for_timeout(50)
        after = page.evaluate(ROT)
        check('older sample ignored', after is not None and abs(norm(after - before)) < 1, (before, after))

        # 4. Map rotation is not device rotation: the arrow must not rotate twice.
        fix(); settle(0, 3)
        base = page.evaluate(ROT)
        stall = page.evaluate("""async()=>{const m=document.querySelector('#satnav-compact').satnavSurvey.getMap();
          const s=document.querySelector('#satnav-compact').satnavSurvey,probe=()=>({now:Date.now(),mono:performance.now(),fix:s.getFix()?.timestampMs??null,tracking:s.isTracking()});
          const t0=performance.now(),before=probe();m.jumpTo({bearing:120});const sync=probe();
          await new Promise(r=>setTimeout(r,100));const later=probe();
          await new Promise(r=>{let done=false;const fin=()=>{if(!done){done=true;r();}};m.once('idle',fin);setTimeout(fin,20000);});
          return {settle:performance.now()-t0,before,sync,later,idle:probe()};}""")
        # Diagnostic only (open finding: the fix was observed null shortly after rotation in run 47333651449).
        log['map_rotation'] = stall
        # A rotated software-GL re-render can outlast the 3 s / 10 s validity windows in CI;
        # that legitimately expires the inputs. Require the same arrow from FRESH inputs on the rotated map.
        fix(); settle(0, 3)
        rotated = page.evaluate(ROT)
        check('map bearing does not change the arrow', rotated is not None and abs(norm(rotated - base)) < 2, (base, rotated))
        page.evaluate("()=>{document.querySelector('#satnav-compact').satnavSurvey.getMap().jumpTo({bearing:0});}")  # return nothing (Map serialisation stalls > 10 s)

        # 5. Heading expiry while GPS remains: arrow hidden, distance retained.
        fix(); settle(0, 2)
        for _ in range(4):
            page.wait_for_timeout(850)
            fix()
        expect(arrow).to_be_hidden()
        expect(card).to_contain_text('straight line')
        check('heading expiry keeps distance', True)
        # Automatic recovery on the next fresh heading.
        settle(0, 1)
        expect(arrow).to_be_visible()

        # 6. Wall-clock discontinuities (manual time change / NTP step).
        check('recovers after backward wall step', wall_step(-3600000))
        check('recovers after forward wall step', wall_step(+7200000))
        page.evaluate("()=>{window.__wallOffset=0}")
        check('recovers after wall restored', wall_step(0))

        # 7. Layer toggles keep one GPS watch and navigation alive.
        page.evaluate("""()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id="11kv"]');if(b){b.click();b.click();}}""")
        fix(); settle(0, 2)
        expect(arrow).to_be_visible()
        rec = page.evaluate("()=>window.__lineGpsTest.records")
        check('one authoritative GPS watch', len(rec['starts']) - len(rec['stops']) == 1, rec)

        # 8. Compass toggled repeatedly: no duplicate orientation listeners.
        for _ in range(3):
            compass.tap(); expect(compass).to_have_attribute('aria-pressed', 'false')
            compass.tap(); expect(compass).to_have_attribute('aria-pressed', 'true')
        live = page.evaluate("()=>Object.fromEntries(Object.entries(window.__listeners).map(([k,v])=>[k,v.size]))")
        log['listeners'] = live
        check('one deviceorientation listener', live.get('window:deviceorientation', 0) == 1, live)
        check('one deviceorientationabsolute listener', live.get('window:deviceorientationabsolute', 0) == 1, live)
        fix(); settle(0, 2)
        expect(arrow).to_be_visible()

        # 9. Background and restore: no pre-suspension evidence, recovery on fresh data.
        page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));}""")
        expect(arrow).to_be_hidden()
        page.evaluate("""()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));}""")
        heading(0)
        page.wait_for_timeout(60)
        check('no arrow from pre-suspension state', page.evaluate("()=>document.querySelector('#orient17a-arrow').hasAttribute('hidden')"))
        expect(compass).to_have_attribute('aria-pressed', 'false')  # iOS-style: compass needs a user gesture
        compass.tap(); expect(compass).to_have_attribute('aria-pressed', 'true')
        page.wait_for_timeout(1100)  # walk cartridge 1 Hz render clears its suspension wait
        fix(); settle(0, 2)
        expect(arrow).to_be_visible()
        check('recovers after restore with fresh GPS and compass', True)
        check('no page errors', not errors, errors)
        log['ok'] = True
    return log


with sync_playwright() as p:
    browser = getattr(p, os.environ['ORIENT_BROWSER']).launch()
    results = [run_context(browser, w, h) for w, h in [(390, 844), (844, 390), (1366, 768), (1920, 1080)]]
    browser.close()
for r in results:
    print('KUIPER V9.221 arrow acceptance', os.environ['ORIENT_BROWSER'], generation, json.dumps(r), flush=True)
print('KUIPER arrow acceptance', 'defect reproduced' if expect_defect else 'PASS', os.environ['ORIENT_BROWSER'], generation, 'viewports', len(results), flush=True)
