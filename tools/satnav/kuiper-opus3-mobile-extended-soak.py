"""KUIPER V9.223 extended mobile-emulation soak (CLAUDE OPUS-3, owner directive items 14 and 15).

One browser context per run, phone sized and touch enabled (390x844 CSS px, DPR 3, is_mobile,
has_touch), on the real composed application. Each lap of about two minutes:
  walk a 3-pin closed loop with simulated GPS at 1 Hz and simulated compass at 4 Hz, Start/Stop
  guidance (a new GPS watch per lap; at most one live), Compass on, UKPN / 11 kV layer toggles,
  postcode address search (postcodes.io answered by a fixed response), offline then online,
  background then foreground (the compass needs the user's tap after return, by design), and a
  return-to-start arrival.
Sensors and lifecycle are simulated: GPS through the existing GPS_SPY, compass through synthetic
deviceorientation events, background through a document.hidden override plus visibilitychange,
connectivity through context.set_offline. This is not physical-device evidence.

Measured at the end of every lap:
  Chromium: post-GC JS heap (CDP HeapProfiler.collectGarbage then Runtime.getHeapUsage), CDP
            Memory.getDOMCounters (documents, nodes, listeners), performance.memory.
  Both:     connected DOM elements, net event listeners (added - removed - finalised), live
            intervals, pending timeouts, in-flight fetch/XHR, map sources/layers/images/tiles,
            and the PSS (else RSS) of the browser's renderer and GPU processes read from /proc.
  Not measurable in WebKit here: JS heap size, forced GC, detached DOM nodes, GPU memory.

Gate: hard invariants (no crash, no page error, no reload, one map canvas and map object, at most
one live GPS watch, no WebGL context loss, every lap's functional checks) and a growth rule. After
the warm-up, a metric fails only if BOTH its least-squares slope exceeds the budget AND the median
of the last third of samples exceeds the median of the first third by more than the budget over the
time between them. Budget = the metric's own post-warm-up median doubling over BUDGET_HOURS (8 h,
one continuous field day). See the job comment in pr-file-size-guard.yml for the reasoning."""
import json
import math
import os
import re
import statistics
import sys
import time
from pathlib import Path
from runpy import run_path
from playwright.sync_api import Error as PlaywrightError, sync_playwright

root = Path(__file__).resolve().parent
READY = run_path(str(root / 'convergence-browser.py'))['READY']
GPS_SPY = run_path(str(root / 'compact-browser.py'))['GPS_SPY']
NAME = os.environ['SOAK_BROWSER']
GENERATION = os.environ.get('SOAK_GENERATION', '202612041613')
SITE = f'http://127.0.0.1:8873/atlas/v/{GENERATION}/'
DURATION = int(os.environ.get('SOAK_DURATION_SECONDS', '6000'))
assert 120 <= DURATION <= 9000, '120-9000 seconds required'
MODE = 'extended' if DURATION >= 3600 else 'smoke'
WARMUP_MIN = min(15.0, DURATION / 60 * 0.25)
BUDGET_HOURS = 8.0
SURVEY = "document.querySelector('#satnav-compact').satnavSurvey"
POSTCODE = {'postcode': 'SW1A 1AA', 'longitude': -0.141588, 'latitude': 51.501009,
            'admin_district': 'Westminster', 'admin_county': None, 'region': 'London'}


def offset(at, north_m, east_m):
    return [at[0] + east_m / (111195.0 * math.cos(math.radians(at[1]))), at[1] + north_m / 111195.0]


A = [0.1, 51.5]
W = offset(A, 150, 0)
B = offset(A, 75, 130)
LOOP = [A, W, B]
STEP_M = 6.0

# Installed before any application script. Counters are O(1) in page memory.
INSTRUMENT = """(()=>{
  const S=window.__o3={listeners:0,onceOrSignal:0,intervals:new Set(),timeouts:new Set(),fetchLive:0,xhrLive:0,losses:0};
  document.addEventListener('webglcontextlost',()=>S.losses++,true);
  const add=EventTarget.prototype.addEventListener,rem=EventTarget.prototype.removeEventListener;
  const reg=new WeakMap();
  const fin=typeof FinalizationRegistry==='function'?new FinalizationRegistry(m=>{for(const s of m.values())S.listeners-=s.size;}):null;
  const cap=o=>typeof o==='boolean'?o:!!(o&&o.capture);
  EventTarget.prototype.addEventListener=function(type,fn,opt){
    if(fn&&(typeof fn==='function'||typeof fn==='object')){
      if(opt&&typeof opt==='object'&&(opt.once||opt.signal))S.onceOrSignal++;
      else{let m=reg.get(this);if(!m){m=new Map();reg.set(this,m);fin?.register(this,m);}
        const k=type+'|'+cap(opt);let s=m.get(k);if(!s){s=new Set();m.set(k,s);}
        if(!s.has(fn)){s.add(fn);S.listeners++;}}}
    return add.call(this,type,fn,opt);};
  EventTarget.prototype.removeEventListener=function(type,fn,opt){
    const s=reg.get(this)?.get(type+'|'+cap(opt));if(s&&s.delete(fn))S.listeners--;
    return rem.call(this,type,fn,opt);};
  const si=window.setInterval,ci=window.clearInterval,st=window.setTimeout,ct=window.clearTimeout;
  window.setInterval=function(...a){const id=si.apply(this,a);S.intervals.add(id);return id;};
  window.setTimeout=function(f,...r){let id;const g=typeof f==='function'?function(...x){S.timeouts.delete(id);return f.apply(this,x);}:f;id=st.call(this,g,...r);if(typeof f==='function')S.timeouts.add(id);return id;};
  const clear=id=>{S.intervals.delete(id);S.timeouts.delete(id);};
  window.clearInterval=function(id){clear(id);return ci.call(this,id);};
  window.clearTimeout=function(id){clear(id);return ct.call(this,id);};
  const f=window.fetch;if(f)window.fetch=function(...a){S.fetchLive++;return f.apply(this,a).finally(()=>S.fetchLive--);};
  const send=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(...a){S.xhrLive++;add.call(this,'loadend',()=>S.xhrLive--);return send.apply(this,a);};
  Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
})()"""

TICK = """a=>{if(a.h!=null&&!document.hidden){const e=new Event('deviceorientation');
  Object.defineProperties(e,{webkitCompassHeading:{value:a.h},webkitCompassAccuracy:{value:10},beta:{value:5},gamma:{value:0}});
  window.dispatchEvent(e);}
  if(a.p)window.__lineGpsTest.emit(a.p,4);}"""

SAMPLE = """()=>{const S=window.__o3,m=window.__GRIDATLAS_V9_MAP__,st=m.getStyle(),q=s=>document.querySelector(s);
  let tiles=null;try{const c=m.style.sourceCaches||m.style.tileManagers;if(c){tiles=0;for(const x of Object.values(c))tiles+=Object.keys(x._tiles||{}).length+(x._cache?.order?.length||0);}}catch(e){tiles=null;}
  const r=window.__lineGpsTest.records;
  return {domElements:document.getElementsByTagName('*').length,netListeners:S.listeners,onceOrSignal:S.onceOrSignal,
    intervals:S.intervals.size,timeouts:S.timeouts.size,fetchLive:S.fetchLive,xhrLive:S.xhrLive,glLosses:S.losses,
    perfMemory:performance.memory?.usedJSHeapSize??null,sources:Object.keys(st.sources).length,layers:st.layers.length,
    images:m.listImages?m.listImages().length:null,tiles,canvases:document.querySelectorAll('canvas.maplibregl-canvas').length,
    mapSame:m===window.__o3Map&&m===%s.getMap(),watchStarts:r.starts.length,watchStops:r.stops.length,
    tracking:%s.isTracking(),loop:%s.isClosedLoop(),route:location.pathname}}""" % (SURVEY, SURVEY, SURVEY)


def proc_memory():
    """PSS (else RSS) in bytes of this machine's browser processes, by role. Linux /proc only."""
    out = {'renderer': 0, 'gpu': 0, 'other': 0, 'source': None}
    for d in Path('/proc').iterdir():
        if not d.name.isdigit():
            continue
        try:
            cmd = (d / 'cmdline').read_bytes().replace(b'\0', b' ').decode(errors='replace')
            if 'ms-playwright' not in cmd and 'WebKit' not in cmd:
                continue
            kb = None
            try:
                m = re.search(r'^Pss:\s+(\d+) kB', (d / 'smaps_rollup').read_text(), re.M)
                if m:
                    kb, out['source'] = int(m.group(1)), 'pss'
            except OSError:
                pass
            if kb is None:
                m = re.search(r'^VmRSS:\s+(\d+) kB', (d / 'status').read_text(), re.M)
                kb, out['source'] = (int(m.group(1)) if m else 0), out['source'] or 'rss'
        except OSError:
            continue
        role = 'renderer' if ('--type=renderer' in cmd or 'WebKitWebProcess' in cmd) else \
               'gpu' if ('--type=gpu-process' in cmd or 'WebKitGPUProcess' in cmd) else 'other'
        out[role] += kb * 1024
    out['total'] = out['renderer'] + out['gpu'] + out['other']
    return out


def trend(points):
    """Growth rule over (minutes, value) points after the warm-up."""
    pts = [(t, v) for t, v in points if v is not None and t >= WARMUP_MIN]
    if len(pts) < 9:
        return {'status': 'insufficient', 'n': len(pts)}
    k = len(pts) // 3
    first, last = pts[:k], pts[-k:]
    h0 = statistics.median(v for _, v in first)
    tm = statistics.fmean(t for t, _ in pts)
    vm = statistics.fmean(v for _, v in pts)
    den = sum((t - tm) ** 2 for t, _ in pts)
    slope = sum((t - tm) * (v - vm) for t, v in pts) / den if den else 0.0
    rise = statistics.median(v for _, v in last) - h0
    span = statistics.median(t for t, _ in last) - statistics.median(t for t, _ in first)
    budget = h0 / (BUDGET_HOURS * 60) if h0 > 0 else None
    fail = budget is not None and slope > budget and rise > budget * span
    return {'status': 'FAIL' if fail else 'ok', 'n': len(pts), 'baseline_median': h0, 'slope_per_min': round(slope, 4),
            'budget_per_min': None if budget is None else round(budget, 4), 'rise_last_vs_first_third': rise,
            'span_min': round(span, 1), 'first': pts[0][1], 'last': pts[-1][1], 'min': min(v for _, v in pts),
            'max': max(v for _, v in pts)}


def main():
    samples, laps, failures, crashes, errors, navs = [], [], [], [], [], []
    with sync_playwright() as p:
        opts = {'args': ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--enable-unsafe-swiftshader',
                         '--enable-precise-memory-info']} if NAME == 'chromium' else {}
        browser = getattr(p, NAME).launch(**opts)
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True,
                                  has_touch=True)
        ctx.add_init_script(INSTRUMENT)
        ctx.add_init_script(GPS_SPY)
        ctx.route('https://api.postcodes.io/**', lambda r: r.fulfill(
            json={'status': 200, 'result': POSTCODE}, headers={'access-control-allow-origin': '*'}))
        ctx.route('https://nominatim.openstreetmap.org/**', lambda r: r.fulfill(
            json=[], headers={'access-control-allow-origin': '*'}))
        page = ctx.new_page()
        page.on('crash', lambda: crashes.append(time.monotonic()))
        page.on('pageerror', lambda e: errors.append(str(e)[:300]))
        page.on('framenavigated', lambda f: navs.append(f.url) if f == page.main_frame else None)
        cdp = None
        if NAME == 'chromium':
            cdp = ctx.new_cdp_session(page)
            cdp.send('HeapProfiler.enable')
        page.goto(SITE, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function(READY, timeout=180000)
        page.evaluate("()=>{window.__o3Map=window.__GRIDATLAS_V9_MAP__;}")
        base_navs = len(navs)
        state = {'h': 0.0, 'pos': list(A)}

        def tick(pos=None, n=1):
            for i in range(n):
                state['h'] = (state['h'] + 7.5) % 360
                page.evaluate(TICK, {'h': state['h'], 'p': pos if i % 4 == 0 else None})
                page.wait_for_timeout(250)

        def press(sel):
            """Real tap when the control is visible; DOM click otherwise (counted)."""
            loc = page.locator(sel)
            try:
                loc.tap(timeout=4000)
                return 'tap'
            except PlaywrightError:
                page.evaluate('s=>document.querySelector(s).click()', sel)
                return 'click'

        def walk_to(target, lap_log):
            start = list(state['pos'])
            dist = math.hypot((target[1] - start[1]) * 111195.0,
                              (target[0] - start[0]) * 111195.0 * math.cos(math.radians(start[1])))
            steps = max(1, round(dist / STEP_M))
            for s in range(1, steps + 1):
                f = s / steps
                state['pos'] = [start[0] + (target[0] - start[0]) * f, start[1] + (target[1] - start[1]) * f]
                tick(state['pos'], 4)

        def guidance():
            return page.locator('#satnav-walk-guidance').text_content() or ''

        def lap(n):
            log = {'lap': n, 'checks': {}, 'presses': []}
            t0 = time.monotonic()
            log['presses'].append(press('#satnav-walk-start'))
            tick(A, 8)
            log['checks']['guiding'] = bool(re.search(r'Waypoint 1 of 3', guidance()))
            if page.evaluate("()=>document.getElementById('field-compass-toggle').getAttribute('aria-pressed')") != 'true':
                page.evaluate("()=>document.getElementById('field-compass-toggle').click()")
            # Leg 1 with layer toggles.
            for sel in ('ukpn_secondary', 'ukpn_secondary', '11kv', '11kv'):
                page.evaluate("id=>document.querySelector(`#scada-ui-container input[data-layer-id=\"${id}\"]`)?.click()", sel)
                tick(state['pos'], 2)
            log['presses'].append(press('#satnav-osm11'))
            tick(state['pos'], 2)
            log['presses'].append(press('#satnav-osm11'))
            walk_to(W, log)
            tick(W, 16)
            log['checks']['advanced_to_2'] = 'Waypoint 2 of 3' in guidance()
            # Leg 2 with a map move and an address search.
            page.evaluate("i=>window.__GRIDATLAS_V9_MAP__.jumpTo({center:[0.1+(i%4)*.015,51.5],zoom:12+(i%3),bearing:(i%4)*30})", n)
            try:
                box = page.locator('#search-input')
                box.fill('SW1A 1AA', timeout=8000)
                box.press('Enter')
                item = page.locator('#search-results .search-result-item[data-location-kind="postcode"]')
                item.wait_for(state='visible', timeout=15000)
                item.click(timeout=8000)
                log['checks']['search'] = True
            except PlaywrightError as exc:
                log['checks']['search'] = False
                log['search_error'] = str(exc)[:200]
            if not page.locator('#satnav-compact').is_visible():
                press('#satnav-toggle')
            walk_to(B, log)
            tick(B, 16)
            log['checks']['advanced_to_3'] = 'Waypoint 3 of 3' in guidance()
            # Leg 3: offline for the first half, then online.
            ctx.set_offline(True)
            page.evaluate("()=>window.dispatchEvent(new Event('offline'))")
            mid = [(B[0] + A[0]) / 2, (B[1] + A[1]) / 2]
            walk_to(mid, log)
            log['checks']['offline_guidance'] = bool(re.search(r'\d+ m to waypoint', guidance()))
            ctx.set_offline(False)
            page.evaluate("()=>window.dispatchEvent(new Event('online'))")
            # Background 5 s, foreground, fresh fix, compass re-tap.
            page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
              Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));}""")
            page.wait_for_timeout(5000)
            log['checks']['suspended'] = 'suspended' in guidance().lower()
            page.evaluate("()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));}")
            log['checks']['compass_suspended'] = (page.locator('#field-compass-reading').text_content() or '').startswith('Compass suspended')
            page.wait_for_timeout(50)
            tick(mid, 8)
            log['checks']['resumed'] = bool(re.search(r'\d+ m to waypoint', guidance()))
            page.evaluate("()=>document.getElementById('field-compass-toggle').click()")
            tick(mid, 4)
            log['checks']['compass_reactivated'] = page.evaluate("()=>document.getElementById('field-compass-toggle').getAttribute('aria-pressed')") == 'true'
            walk_to(A, log)
            tick(A, 16)
            log['checks']['arrived'] = 'Near last pin' in guidance()
            log['arrow_visible_at_end'] = page.evaluate("()=>!document.getElementById('orient17a-arrow').hasAttribute('hidden')")
            log['presses'].append(press('#satnav-walk-stop'))
            tick(None, 4)
            log['seconds'] = round(time.monotonic() - t0, 1)
            return log

        # Setup: plan, return-to-start on, compass on.
        if not page.locator('#satnav-compact').is_visible():
            press('#satnav-toggle')
        page.evaluate(f"pts=>{SURVEY}.replacePlan(pts)", LOOP)
        loop_ok = page.evaluate(f"()=>{SURVEY}.setClosedLoop(true)")
        page.locator('#satnav-walk-mode').select_option('direct')
        assert loop_ok and page.evaluate(f"()=>{SURVEY}.isClosedLoop()"), 'return-to-start could not be enabled'
        page.evaluate("()=>{const b=document.querySelector('#scada-ui-container input[data-layer-id=\"ukpn_secondary\"]');if(b&&!b.checked)b.click();}")
        start = time.monotonic()
        n = 0
        while time.monotonic() - start < DURATION:
            if crashes:
                break
            try:
                log = lap(n)
            except PlaywrightError as exc:
                log = {'lap': n, 'checks': {'completed': False}, 'error': str(exc)[:400]}
                ctx.set_offline(False)
                if crashes:
                    laps.append(log)
                    break
                try:
                    page.evaluate("()=>{delete document.hidden;delete document.visibilityState;}")
                    if page.locator('#satnav-walk-stop').is_visible():
                        press('#satnav-walk-stop')
                except PlaywrightError:
                    pass
            minutes = (time.monotonic() - start) / 60
            rt0 = time.monotonic()
            s = page.evaluate(SAMPLE)
            s['roundtripMs'] = round((time.monotonic() - rt0) * 1000, 1)
            if cdp:
                cdp.send('HeapProfiler.collectGarbage')
                s['cdpHeapUsed'] = cdp.send('Runtime.getHeapUsage')['usedSize']
                dc = cdp.send('Memory.getDOMCounters')
                s['cdpDocuments'], s['cdpNodes'], s['cdpListeners'] = dc['documents'], dc['nodes'], dc['jsEventListeners']
            s['proc'] = proc_memory()
            s['minutes'] = round(minutes, 2)
            bad = [k for k, v in log['checks'].items() if v is False]
            hard = []
            if s['canvases'] != 1 or not s['mapSame']:
                hard.append('map instance')
            if s['watchStarts'] - s['watchStops'] > 1:
                hard.append('more than one live GPS watch')
            if s['glLosses']:
                hard.append('WebGL context lost')
            if len(navs) != base_navs or not s['route'].endswith(f'/atlas/v/{GENERATION}/'):
                hard.append('page reloaded or navigated')
            if not s['loop']:
                hard.append('return-to-start setting lost')
            if bad or hard:
                failures.append({'lap': n, 'functional': bad, 'invariants': hard, 'error': log.get('error')})
            laps.append(log)
            samples.append(s)
            print(json.dumps({'lap': n, 'seconds': log.get('seconds'), 'checks': log['checks'],
                              'presses': log.get('presses'), 'arrow_visible_at_end': log.get('arrow_visible_at_end'),
                              'sample': s}), flush=True)
            n += 1
        elapsed = time.monotonic() - start
        ctx.close()
        browser.close()

    def series(key, sub=None):
        return [(s['minutes'], (s[key][sub] if sub else s.get(key))) for s in samples]

    gated = ['domElements', 'netListeners', 'intervals', 'layers', 'sources']
    if NAME == 'chromium':
        gated = ['cdpHeapUsed', 'cdpNodes', 'cdpListeners'] + gated
    reported = ['timeouts', 'fetchLive', 'xhrLive', 'images', 'tiles', 'perfMemory', 'roundtripMs', 'cdpDocuments']
    trends = {k: trend(series(k)) for k in gated}
    observed = {k: trend(series(k)) for k in reported if any(s.get(k) is not None for s in samples)}
    for role in ('renderer', 'gpu', 'total'):
        observed['proc_' + role] = trend(series('proc', role))
    growth_fail = [k for k, v in trends.items() if v['status'] == 'FAIL']
    insufficient = [k for k, v in trends.items() if v['status'] == 'insufficient']
    summary = {'browser': NAME, 'generation': GENERATION, 'mode': MODE, 'duration_s': DURATION,
               'elapsed_s': round(elapsed, 1), 'laps': len(laps), 'samples': len(samples), 'warmup_min': WARMUP_MIN,
               'budget': f'post-warm-up median doubles in {BUDGET_HOURS:g} h', 'crashes': len(crashes),
               'pageerrors': errors[:5], 'pageerror_count': len(errors), 'failures': failures[:20],
               'failure_count': len(failures), 'gated_trends': trends, 'observed_trends': observed,
               'proc_memory_source': samples[-1]['proc']['source'] if samples else None,
               'not_measurable': [] if NAME == 'chromium' else
               ['JS heap size', 'forced GC', 'detached DOM nodes', 'GPU memory'],
               'physical_device': False}
    print('OPUS3 mobile soak SUMMARY ' + json.dumps(summary), flush=True)
    problems = []
    if crashes:
        problems.append('crash')
    if errors:
        problems.append('page errors')
    if failures:
        problems.append('lap failures')
    if growth_fail:
        problems.append('growth beyond budget: ' + ', '.join(growth_fail))
    if MODE == 'extended' and insufficient:
        problems.append('insufficient samples: ' + ', '.join(insufficient))
    if elapsed < DURATION and not crashes:
        problems.append('ended early')
    if problems:
        print(f'OPUS3 mobile soak FAIL {NAME} {GENERATION} {MODE} ' + '; '.join(problems), flush=True)
        sys.exit(1)
    print(f'OPUS3 mobile soak PASS {NAME} {GENERATION} {MODE} laps {len(laps)} elapsed {round(elapsed)} s', flush=True)


main()
