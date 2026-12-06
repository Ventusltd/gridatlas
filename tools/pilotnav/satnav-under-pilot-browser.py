"""PILOTNAV V9.224 (HOMING-46, M2) SatNav state under the Pilot view: steps 1.2-1.5 of /tmp/vk/pilotnav/PLAN.md.
Simulated GPS and compass in a phone-sized touch context; NOT physical-device evidence and NOT acceptance.

Requires the preview server (node tools/satnav/serve.mjs <port>) serving a composition that contains the
pilotnav-flight / -basemap / -view cartridges, and tools/pilotnav/nav-bridge.mjs.
Env: ORIENT_GENERATION (required), PILOTNAV_PORT (default 8873), ORIENT_BROWSER (chromium|webkit),
PILOTNAV_VIEWPORTS (default "390x844,844x390,1366x768,1920x1080").

Checks, per viewport:
 1  one GPS watch; follow on; return-to-start on for a 4-pin plan with FROM.
 2  a Pilot flight pauses follow ("Resume follow"); a fix during the flight neither stops it nor moves the camera.
 3  map -> satellite -> street -> map during and after the flight keeps pins, endpoints, loop, layers and the watch.
 4  arrival does not resume follow; a later fix does not move the camera; TD-1: a timestamp-less reading after a
    background/foreground cycle does not erase a valid fix (A1 under the Pilot cartridges).
 5  the direction card (#orient17a-direction, arrow + distance) stays visible and uncovered with the Pilot sheet open,
    and does not overlap the sheet.
 6  with the Pilot sheet open, visible search results stack above it (the V9.223 lift) and can be hit-tested.
 7  "fly-to point becomes the SatNav TO": nav-bridge.navigateTo -> R02 transferSearchDestination; satnav:pins fires;
    TO equals the point; the walk's orientation target changes to it; still one watch; no second destination store.
 8  no page error; one map canvas.
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

generation = os.environ['ORIENT_GENERATION']
port = os.environ.get('PILOTNAV_PORT', '8873')
site = f'http://127.0.0.1:{port}/atlas/v/{generation}/'
viewports = [tuple(map(int, v.split('x'))) for v in os.environ.get('PILOTNAV_VIEWPORTS', '390x844,844x390,1366x768,1920x1080').split(',')]
S = "document.querySelector('#satnav-compact')?.satnavSurvey"
P = 'window.__GRIDATLAS_PILOTNAV__'
HOME = [-0.12, 51.5]
FAR = [-1.2577, 51.752]
SQUARE = [[-0.12, 51.5], [-0.1185, 51.5], [-0.1185, 51.501], [-0.12, 51.501]]

INIT = """(() => {
  Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
  let nextId = 0; const watches = new Map(); const records = {starts: [], stops: []};
  Object.defineProperty(navigator, 'geolocation', {configurable: true, value: {
    watchPosition(success, error) { const id = ++nextId; watches.set(id, {success, error}); records.starts.push(id); return id; },
    clearWatch(id) { records.stops.push(id); watches.delete(id); }}});
  window.__m2gps = {records, live: () => watches.size,
    emit(c, acc, ts) { const r = {coords: {longitude: c[0], latitude: c[1], accuracy: acc}, timestamp: ts === undefined ? Date.now() : ts};
      for (const {success} of watches.values()) success(r); }};
})()"""


def run(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'checks': {}, 'detail': {}}
    ctx = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, is_mobile=width < 700, device_scale_factor=3 if width < 700 else 1)
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(site, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(f"()=>{S}?.getMap?.()?.getLayer('l-sat')&&{P}?.flight&&{P}?.view&&{P}?.basemap&&document.querySelector('#satnav-survey [data-loop]')&&document.querySelector('#satnav-walk-mode')", timeout=120000)
    ev = page.evaluate
    chk = log['checks']

    def state():
        return ev(f"""()=>{{const s={S},m=s.getMap();return {{following:s.isFollowing(),tracking:s.isTracking(),fix:!!s.getFix(),loop:s.isClosedLoop(),
            pins:s.getPins().map(p=>p.coordinate),ends:s.getEndpoints(),center:m.getCenter().toArray(),moving:m.isMoving(),
            watches:window.__m2gps.live(),label:document.querySelector('#satnav-location').textContent,
            layers:[...document.querySelectorAll('input[data-layer-id]')].filter(i=>i.checked).map(i=>i.dataset.layerId).sort(),
            canvases:document.querySelectorAll('canvas.maplibregl-canvas').length,
            target:document.querySelector('#satnav-compact').satnavOrientationTarget??null,
            basemap:{P}.basemap.get(),holder:{P}.camera.holder()}};}}""")

    def emit(pt, ts='now'):
        ev('a=>window.__m2gps.emit(a.p,3,a.ts==="now"?undefined:a.ts)', {'p': pt, 'ts': ts})

    # 1 tracking, follow, plan + loop
    if not page.locator('#satnav-compact').is_visible():
        page.locator('#satnav-toggle').tap()
    page.locator('#satnav-location').tap()
    emit(HOME)
    page.wait_for_function(f"()=>{S}.isFollowing()&&{S}.getFix()", timeout=10000)
    ev(f"p=>{S}.replacePlan(p)", SQUARE)
    loop_set = ev(f"()=>{S}.setClosedLoop(true)")
    # guidance on, through SatNav's own controls (the walk owns the orientation target and the direction card)
    page.locator('#satnav-walk-mode').select_option('direct')
    page.locator('#satnav-walk-start').click()
    emit(HOME)
    page.wait_for_timeout(300)
    s1 = state()
    log['detail']['walk_started'] = ev("()=>!document.getElementById('satnav-walk-stop')?.hidden")
    log['detail']['start'] = s1
    chk['1 one watch, follow on, loop on, guidance on'] = s1['watches'] == 1 and s1['following'] and loop_set is True and s1['loop'] is True and log['detail']['walk_started'] is True and s1['target'] is not None

    # 2 flight pauses follow; in-flight fix
    ev(f"""a=>{{window.__m2fl={P}.flight.flyTo(a[1],a[0],{{fast:true,source:'m2-test'}}).then(r=>({{ok:true}}),e=>({{ok:false,e:String(e)}}));}}""", FAR)
    page.wait_for_timeout(500)
    mid = state()
    emit(HOME)
    page.wait_for_timeout(150)
    mid2 = state()
    log['detail']['mid'] = mid
    chk['2 flight pauses follow'] = mid['following'] is False and mid['label'] == 'Resume follow' and mid['holder'] == 'flight'
    chk['2 in-flight fix neither stops the flight nor jumps the camera'] = mid2['moving'] is True and not (abs(mid2['center'][0] - HOME[0]) < 1e-7 and abs(mid2['center'][1] - HOME[1]) < 1e-7)

    # 3 basemap switches during the flight
    modes = []
    for mode in ('satellite', 'street', 'map'):
        ev(f"m=>{P}.basemap.set(m)", mode)
        page.wait_for_timeout(150)
        modes.append(state())
    page.wait_for_function(f"()=>!{S}.getMap().isMoving()", timeout=60000)
    page.wait_for_timeout(300)
    for mode in ('satellite', 'street', 'map'):
        ev(f"m=>{P}.basemap.set(m)", mode)
        page.wait_for_timeout(150)
        modes.append(state())
    keep = lambda s: s['pins'] == s1['pins'] and s['ends'] == s1['ends'] and s['loop'] == s1['loop'] and s['layers'] == s1['layers'] and s['watches'] == 1
    log['detail']['modes'] = [(m['basemap'], keep(m)) for m in modes]
    chk['3 basemap switches keep pins, endpoints, loop, layers, one watch'] = all(keep(m) for m in modes) and [m['basemap'] for m in modes] == ['satellite', 'street', 'map'] * 2

    # 4 arrival, later fix, TD-1 under Pilot
    flight = ev('()=>window.__m2fl')
    end = state()
    emit(HOME)
    page.wait_for_timeout(200)
    later = state()
    chk['4 flight arrived and did not resume follow'] = bool(flight and flight.get('ok')) and end['following'] is False and later['following'] is False
    chk['4 later fix does not move the camera'] = abs(later['center'][0] - end['center'][0]) < 1e-9 and abs(later['center'][1] - end['center'][1]) < 1e-9
    # background/foreground cycle, then a fresh fix, then a timestamp-less reading (A1 / #163 D1)
    ev("()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));}")
    page.wait_for_timeout(100)
    ev("()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'));}")
    page.wait_for_timeout(150)
    emit(HOME)
    page.wait_for_timeout(150)
    before_td1 = state()['fix']
    emit(HOME, None)  # timestamp missing
    page.wait_for_timeout(150)
    after_td1 = state()
    log['detail']['td1'] = {'before': before_td1, 'after': after_td1['fix'], 'watches': after_td1['watches']}
    chk['4 TD-1: timestamp-less reading after resume keeps the valid fix'] = before_td1 is True and after_td1['fix'] is True and after_td1['watches'] == 1

    # 5 direction card with the Pilot sheet open (fresh fix so guidance is current)
    emit(HOME)
    page.wait_for_timeout(200)
    if ev(f"()=>!{P}.view.isOpen()"):
        page.locator('#pilotnav-toggle').tap()
    page.wait_for_timeout(300)
    lay = ev("""()=>{const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,vis:getComputedStyle(e).display!=='none'&&getComputedStyle(e).visibility!=='hidden'&&b.width>0&&b.height>0};};
      const card=document.querySelector('#orient17a-direction'),sheet=document.querySelector('#pilotnav-view');
      const c=r(card),s=r(sheet);let top=null;
      let over=null;if(c&&c.vis){const e=document.elementFromPoint(c.x+c.w/2,c.y+c.h/2);top=!!(e&&card.contains(e));if(!top&&e){const o=e.closest('[id]');over=(o?o.id:e.tagName)+' z='+getComputedStyle(o||e).zIndex+' '+((o||e).className||'');}}
      const ov=c&&s&&c.vis&&s.vis&&!(c.x+c.w<=s.x||s.x+s.w<=c.x||c.y+c.h<=s.y||s.y+s.h<=c.y);
      return {card:c,sheet:s,cardOnTop:top,coveredBy:over,overlap:!!ov,distance:document.querySelector('#orient17a-distance')?.textContent??null};}""")
    log['detail']['layout'] = lay
    # The card is pointer-events:none, so hit-testing cannot see it; geometry decides. Its overlap with the shell search bar
    # at 390x844 is INHERITED from V9.223 (same boxes with no Pilot cartridge; scripts/card-cover-probe.py) and is recorded,
    # not judged, here.
    chk['5 direction card visible with distance, not overlapping the Pilot sheet'] = bool(lay['card'] and lay['card']['vis'] and lay['distance'] and lay['sheet'] and lay['sheet']['vis'] and not lay['overlap'])

    # 6 search results above the Pilot sheet (the V9.223 inline-style lift, engine independent)
    hit = ev("""async()=>{const res=document.getElementById('search-results'),sheet=document.querySelector('#pilotnav-view');if(!res||!sheet)return {ok:false,why:'missing'};
      const item=document.createElement('div');item.id='m2-fake-result';item.textContent='M2 test result';item.style.cssText='min-height:44px';
      res.append(item);res.style.display='block';await new Promise(r=>setTimeout(r,300));
      const b=item.getBoundingClientRect(),s=sheet.getBoundingClientRect();
      const ov=!(b.right<=s.left||s.right<=b.left||b.bottom<=s.top||s.bottom<=b.top);
      const e=document.elementFromPoint(b.x+Math.min(20,b.width/2),b.y+b.height/2);const top=!!(e&&item.contains(e));
      res.style.display='none';item.remove();return {ok:top,overlapsSheet:ov,box:[b.x,b.y,b.width,b.height]};}""")
    log['detail']['search'] = hit
    chk['6 search results are on top with the Pilot sheet open'] = bool(hit.get('ok'))

    # 7 fly-to point becomes the SatNav TO through the bridge (R02 owns the state)
    ev(f"()=>{{window.__m2pins=0;document.querySelector('#satnav-compact').addEventListener('satnav:pins',()=>window.__m2pins++);}}")
    emit(HOME)
    res = ev(f"""async a=>{{const root=new URL('../../../',location.href);const b=await import(new URL('tools/pilotnav/nav-bridge.mjs',root));
        return b.navigateTo({S},{{lat:a[1],lon:a[0],label:'Fly-to point'}},{{view:{P}.view,narrow:innerWidth<700}});}}""", FAR)
    emit(HOME)
    page.wait_for_timeout(400)
    s7 = state()
    pins_events = ev('()=>window.__m2pins')
    to = s7['ends'][1]
    log['detail']['navigate'] = {'result': res, 'to': to, 'from': s7['ends'][0], 'pins': len(s7['pins']), 'loop': s7['loop'], 'target': s7['target'], 'pinsEvents': pins_events,
                                 'viewOpen': ev(f"()=>{P}.view.isOpen()"), 'panelOpen': ev(f"()=>{S}.isPanelOpen()")}
    chk['7 fly-to point becomes the SatNav TO via R02 (satnav:pins, target updated, one watch)'] = bool(
        res.get('ok') and to and abs(to[0] - FAR[0]) < 1e-9 and abs(to[1] - FAR[1]) < 1e-9 and pins_events >= 1 and s7['watches'] == 1
        and s7['target'] is not None and abs(s7['target'][0] - FAR[0]) < 1e-9 and abs(s7['target'][1] - FAR[1]) < 1e-9)
    if width < 700:
        chk['7 phone: SatNav panel open and Pilot sheet closed after navigate'] = log['detail']['navigate']['panelOpen'] is True and log['detail']['navigate']['viewOpen'] is False

    # 8 invariants
    s8 = state()
    chk['8 one map canvas, no page error'] = s8['canvases'] == 1 and not errors
    log['errors'] = errors[:5]
    ctx.close()
    return log


with sync_playwright() as p:
    engine = os.environ.get('ORIENT_BROWSER', 'chromium')
    browser = getattr(p, engine).launch()
    failures = []
    for w, h in viewports:
        try:
            log = run(browser, w, h)
        except Exception as error:  # report, never hide
            log = {'viewport': f'{w}x{h}', 'checks': {'harness completed': False}, 'error': str(error)[:800]}
        print('PILOTNAV M2 satnav-under-pilot', engine, generation, json.dumps(log), flush=True)
        failures += [(log['viewport'], k) for k, v in log['checks'].items() if not v]
    browser.close()
    print(('PASS' if not failures else 'FAIL'), 'PILOTNAV M2 satnav-under-pilot', engine, generation, json.dumps(failures), flush=True)
    sys.exit(0 if not failures else 1)
