"""PILOTNAV V9.224 (YAWRATE-29, M3) browser proof on the composed application: ONE camera authority, flight,
FAST, map/satellite/street and fly-to-anywhere. Simulated sensors only (GPS spy from compact-browser.py);
no physical-device claim. Every scenario runs at each viewport.

  A. one canvas, one map, the PILOTNAV API, PILOT button in the dock, no page error
  B. a flight pauses SatNav follow (R02 text "Resume follow"); GPS fixes during the flight do not move the
     camera; arrival keeps follow paused, pins, destination, closed loop and the single GPS watch
  C. a real gesture cancels a flight ('cancelled'); the camera holder goes user -> none
  D. another GridAtlas writer (map.flyTo, as search does) wins: the flight yields and that move completes
  E. FAST cruise moves along the heading and climbs; moveend stays at a few per second; Stop releases
  F. map / satellite / street: shell 'l-sat' reused, street directly above it, camera unchanged, radios in step
  G. fly to anywhere from the sheet: an OS grid reference flies with its Helmert caveat; a place name goes to
     GridAtlas search
  H. phone: PILOT and the SatNav panel never overlap; SatNav state is unchanged by either
  I. prefers-reduced-motion: a flight is an instant jump
Environment: ORIENT_GENERATION (default the V9.224 generation under test), PILOTNAV_SITE (default
http://127.0.0.1:8873), PILOTNAV_LOCAL_VENDOR=<dir with maplibre-gl.js/css 3.6.2> to serve MapLibre locally
when the CDN is unreachable (sandbox only; CI uses the real CDN)."""
import json
import math
import os
import sys
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

gps = run_path(str(Path(__file__).resolve().parents[1] / 'satnav' / 'compact-browser.py'))['GPS_SPY']
generation = os.environ.get('ORIENT_GENERATION', 'm3test')
site = os.environ.get('PILOTNAV_SITE', 'http://127.0.0.1:8873') + f'/atlas/v/{generation}/'
vendor = os.environ.get('PILOTNAV_LOCAL_VENDOR')
SURVEY = "document.querySelector('#satnav-compact')?.satnavSurvey"
PN = 'window.__GRIDATLAS_PILOTNAV__'
START = [-0.1276, 51.5072]
FAR = {'lat': 53.4808, 'lon': -2.2426}


def km(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    d = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 6378.137 * 2 * math.asin(math.sqrt(d))


def local_routes(ctx):
    if not vendor:
        return
    blank = {'version': 8, 'sources': {}, 'layers': [{'id': 'bg', 'type': 'background', 'paint': {'background-color': '#000'}}]}
    ctx.route('https://cdn.jsdelivr.net/npm/maplibre-gl@3.6.2/dist/maplibre-gl.js',
              lambda r: r.fulfill(path=os.path.join(vendor, 'maplibre-gl.js'), content_type='text/javascript'))
    ctx.route('https://cdn.jsdelivr.net/npm/maplibre-gl@3.6.2/dist/maplibre-gl.css',
              lambda r: r.fulfill(path=os.path.join(vendor, 'maplibre-gl.css'), content_type='text/css'))
    ctx.route('https://basemaps.cartocdn.com/**', lambda r: r.fulfill(json=blank))
    for host in ('https://server.arcgisonline.com/**', 'https://tile.openstreetmap.org/**'):
        ctx.route(host, lambda r: r.abort())


def run(browser, width, height, reduced=False):
    log = {'viewport': f'{width}x{height}', 'reduced': reduced, 'checks': []}
    with browser.new_context(viewport={'width': width, 'height': height}, has_touch=True,
                             reduced_motion='reduce' if reduced else 'no-preference') as ctx:
        ctx.add_init_script(gps)
        local_routes(ctx)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(site, wait_until='domcontentloaded', timeout=90000)
        page.wait_for_function(f"()=>{SURVEY}?.getMap()?.getLayer('l-sat') && {PN}?.flight && {PN}.basemap && {PN}.view", timeout=120000)

        def check(name, cond, detail=None):
            log['checks'].append(name)
            assert cond, (log['viewport'], name, detail)

        def ev(js, arg=None):
            return page.evaluate(js, arg)

        def centre():
            return ev("()=>{const c=window.__GRIDATLAS_V9_MAP__.getCenter();return [c.lng,c.lat]}")

        def emit(pt, acc=4):
            ev('a=>window.__lineGpsTest.emit(a.p,a.acc)', {'p': pt, 'acc': acc})

        def start_flight(to, opts='{}'):
            ev(f"a=>{{window.__pnResult=null;{PN}.flight.flyTo(a.lat,a.lon,{opts}).then(v=>window.__pnResult={{ok:v}},e=>window.__pnResult={{err:String(e)}})}}", to)

        def result(timeout=40000):
            page.wait_for_function('()=>window.__pnResult!==null', timeout=timeout)
            return ev('()=>window.__pnResult')

        def nav_state():
            return ev(f"()=>({{pins:{SURVEY}.getPins().map(p=>p.coordinate),ends:{SURVEY}.getEndpoints(),loop:{SURVEY}.isClosedLoop(),starts:[...window.__lineGpsTest.records.starts],stops:[...window.__lineGpsTest.records.stops]}})")

        # A
        check('A one map canvas', ev("()=>document.querySelectorAll('canvas.maplibregl-canvas').length") == 1)
        check('A api attached', ev(f"()=>['camera','flight','basemap','view'].every(k=>!!{PN}[k])"))
        check('A root frozen', ev(f"()=>Object.isFrozen({PN})&&Object.isFrozen({PN}.flight)&&Object.isFrozen({PN}.basemap)"))
        check('A extend refuses a second view and unknown names', ev(f"""()=>{{const t=f=>{{try{{f();return false}}catch(e){{return true}}}};
            return t(()=>{PN}.extend('view',{{}}))&&t(()=>{PN}.extend('camera',{{}}))&&t(()=>{PN}.extend('nope',{{}}))}}"""))
        check('A DARK pill in the dock', ev("()=>!!document.querySelector('#pilotnav-dark')"))
        check('A version', ev(f'()=>{PN}.version') == 'v9.224')
        check('A PILOT toggle in the dock or page', ev("()=>!!document.querySelector('#pilotnav-toggle')"))
        if reduced:
            ev(f'()=>{PN}.flight.flyTo(51.6,-1.2,{{source:"test"}})')
            page.wait_for_timeout(100)
            c = centre()
            check('I reduced motion: instant jump', km(c, [-1.2, 51.6]) < 0.01, c)
            check('I no page errors', not errors, errors)
            return log

        # B: follow is paused by a flight, and stays paused
        if not page.locator('#satnav-compact').is_visible():
            page.locator('#satnav-toggle').tap()
        page.locator('#satnav-location').tap()
        page.wait_for_function('()=>window.__lineGpsTest.records.starts.length===1', timeout=5000)
        emit(START)
        page.wait_for_function(f'()=>{SURVEY}.isFollowing()&&!!{SURVEY}.getFix()', timeout=8000)
        before = nav_state()
        check('B holder is follow before flight', ev(f'()=>{PN}.camera.holder()') == 'follow')
        start_flight(FAR, '{source:"test"}')
        check('B flight pauses follow', ev(f'()=>{SURVEY}.isFollowing()') is False)
        check('B holder flight', ev(f'()=>{PN}.camera.holder()') == 'flight')
        expect(page.locator('#satnav-location')).to_have_text('Resume follow')
        mid = []
        for i in range(4):
            page.wait_for_timeout(400)
            emit([START[0] + i * 1e-5, START[1]])
            mid.append(centre())
        dists = [km(m, START) for m in mid]
        check('B GPS fixes during flight never pull the camera back', all(b >= a for a, b in zip(dists, dists[1:])) and dists[-1] > dists[0], dists)
        check('B flight still in progress after the fixes', ev(f'()=>{PN}.camera.holder()') == 'flight')
        r = result()
        check('B arrival resolves', 'ok' in r, r)
        check('B arrived', km(centre(), [FAR['lon'], FAR['lat']]) < 0.01, centre())
        check('B follow still paused after arrival', ev(f'()=>{SURVEY}.isFollowing()') is False)
        emit([START[0] + 5e-5, START[1]])
        page.wait_for_timeout(300)
        check('B a fix after arrival does not move the camera', km(centre(), [FAR['lon'], FAR['lat']]) < 0.01, centre())
        after = nav_state()
        check('B pins, endpoints, loop and the single watch unchanged', before == after, (before, after))
        check('B holder released', ev(f'()=>{PN}.camera.holder()') is None)

        # C: a real gesture cancels the flight
        start_flight({'lat': 52.2, 'lon': -1.5}, '{fast:true}')
        page.wait_for_timeout(500)
        x, y = ev("""()=>{const c=document.querySelector('canvas.maplibregl-canvas'),r=c.getBoundingClientRect();
            for(let fy=.3;fy<.8;fy+=.05)for(let fx=.15;fx<.7;fx+=.05){const x=r.left+r.width*fx,y=r.top+r.height*fy;
            if(document.elementFromPoint(x,y)===c&&document.elementFromPoint(x+60,y+40)===c)return [x,y];}return null}""")
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 60, y + 40, steps=6); page.mouse.up()
        r = result(10000)
        check('C gesture cancels flight', r == {'err': 'cancelled'}, r)
        check('C gesture counted', ev(f'()=>{PN}.flight.debug().gestures') >= 1)
        page.wait_for_function(f'()=>{PN}.camera.holder()===null', timeout=5000)

        # D: another writer wins
        start_flight({'lat': 52.5, 'lon': -1.9})
        page.wait_for_timeout(400)
        ev("()=>window.__GRIDATLAS_V9_MAP__.flyTo({center:[-3.19,55.95],zoom:9,duration:300})")
        r = result(10000)
        check('D external writer cancels flight', r == {'err': 'cancelled'}, r)
        page.wait_for_function("()=>!window.__GRIDATLAS_V9_MAP__.isMoving()", timeout=5000)
        check('D external move completed undisturbed', km(centre(), [-3.19, 55.95]) < 0.05, centre())
        check('D yield counted', ev(f'()=>{PN}.flight.debug().yielded') >= 1)

        # E: FAST cruise
        ev(f'()=>{PN}.flight.flyTo(52.0,-1.0,{{instant:true,zoom:15}})')
        page.wait_for_timeout(100)
        ev("()=>{window.__pnEnds=0;window.__GRIDATLAS_V9_MAP__.on('moveend',()=>window.__pnEnds++)}")
        z0, c0 = ev('()=>window.__GRIDATLAS_V9_MAP__.getZoom()'), centre()
        ev(f'()=>{PN}.flight.setFast(3)')
        page.wait_for_timeout(2000)
        d = ev(f'()=>{PN}.flight.debug()')
        check('E cruising under the flight lease', d['kind'] == 'cruise' and d['holder'] == 'flight', d)
        check('E speed eases up', 0 < d['speed'] <= 2500, d)
        check('E moved', km(centre(), c0) > 0.1, (c0, centre()))
        check('E climbs (zoom out) with speed', ev('()=>window.__GRIDATLAS_V9_MAP__.getZoom()') < z0, z0)
        ends = ev('()=>window.__pnEnds')
        check('E moveend at a few per second, not per frame', 2 <= ends <= 16, ends)
        ev(f'()=>{{{PN}.flight.stop();{PN}.flight.setFast(0)}}')
        page.wait_for_function(f'()=>{PN}.camera.holder()===null', timeout=5000)

        # F: basemaps
        cam = ev("()=>{const m=window.__GRIDATLAS_V9_MAP__;return [m.getCenter().lng,m.getCenter().lat,m.getZoom(),m.getBearing(),m.getPitch()]}")
        ev(f'()=>{PN}.basemap.set("satellite")')
        check('F satellite reuses shell l-sat', ev("()=>window.__GRIDATLAS_V9_MAP__.getLayoutProperty('l-sat','visibility')") == 'visible')
        check('F shell radio in step', ev("()=>document.querySelector('input[name=bm][value=sat]')?.checked") in (True, None))
        check('F satellite credit', 'Esri' in ev("()=>document.querySelector('#pilotnav-basemap-credit').textContent"))
        ev(f'()=>{PN}.basemap.set("street")')
        order = ev("()=>window.__GRIDATLAS_V9_MAP__.getStyle().layers.map(l=>l.id)")
        check('F street directly above l-sat', order.index('pilotnav-street') == order.index('l-sat') + 1, order[:6])
        check('F street visible, satellite hidden', ev(f'()=>{PN}.basemap.get()') == 'street')
        check('F street credit', 'OpenStreetMap' in ev("()=>document.querySelector('#pilotnav-basemap-credit').textContent"))
        cam2 = ev("()=>{const m=window.__GRIDATLAS_V9_MAP__;return [m.getCenter().lng,m.getCenter().lat,m.getZoom(),m.getBearing(),m.getPitch()]}")
        check('F camera unchanged by basemap switches', cam == cam2, (cam, cam2))
        if ev("()=>!!document.querySelector('input[name=bm][value=dark]')"):
            ev("()=>{const r=document.querySelector('input[name=bm][value=dark]');r.checked=true;r.dispatchEvent(new Event('change',{bubbles:true}))}")
            page.wait_for_timeout(50)
            check('F shell radio back to dark -> map', ev(f'()=>{PN}.basemap.get()') == 'map')
        ev(f'()=>{PN}.basemap.set("map")')

        # J: DARK overlay: no camera change, rasters dimmed, glow under line layers, focus ring, hash, clean exit
        cam = ev("()=>{const m=window.__GRIDATLAS_V9_MAP__;return [m.getCenter().lng,m.getCenter().lat,m.getZoom(),m.getBearing(),m.getPitch()]}")
        lines_before = ev("()=>window.__GRIDATLAS_V9_MAP__.getStyle().layers.length")
        page.locator('#pilotnav-dark').click()
        page.wait_for_function(f"()=>{PN}.basemap.darkState().on&&!!window.__GRIDATLAS_V9_MAP__.getLayer('pilotnav-dark-mask')", timeout=5000)
        check('J DARK pill pressed', ev("()=>document.querySelector('#pilotnav-dark').getAttribute('aria-pressed')") == 'true')
        check('J satellite raster dimmed', ev("()=>window.__GRIDATLAS_V9_MAP__.getPaintProperty('l-sat','raster-saturation')") == -1)
        check('J hash records radius', 'dark=5' in ev('()=>location.hash'))
        ev(f'()=>{PN}.basemap.dark(true,2)')
        check('J radius 2 km', ev(f'()=>{PN}.basemap.darkState().km') == 2 and 'dark=2' in ev('()=>location.hash'))
        cam2 = ev("()=>{const m=window.__GRIDATLAS_V9_MAP__;return [m.getCenter().lng,m.getCenter().lat,m.getZoom(),m.getBearing(),m.getPitch()]}")
        check('J camera unchanged by DARK', cam == cam2, (cam, cam2))
        page.locator('#pilotnav-dark').click()
        page.wait_for_timeout(100)
        check('J DARK off restores', ev(f'()=>!{PN}.basemap.darkState().on') and ev("()=>!window.__GRIDATLAS_V9_MAP__.getLayer('pilotnav-dark-mask')")
              and ev("()=>window.__GRIDATLAS_V9_MAP__.getPaintProperty('l-sat','raster-saturation')") in (0, None)
              and 'dark=' not in ev('()=>location.hash'))
        check('J no glow layer left', ev("()=>window.__GRIDATLAS_V9_MAP__.getStyle().layers.filter(l=>l.id.startsWith('pilotnav-dark')).length") == 0)
        check('J layer count back', ev("()=>window.__GRIDATLAS_V9_MAP__.getStyle().layers.length") == lines_before)

        # K: fly to a substation (the action M2's substation search calls)
        ev(f"""()=>{{window.__pnResult=null;{PN}.flight.flyToSubstation({{name:'Test substation',id:'t1',source:'test',
            geometry:{{type:'Polygon',coordinates:[[[-1.30,51.60],[-1.28,51.60],[-1.28,51.62],[-1.30,51.62],[-1.30,51.60]]]}}}},{{card:false}})
            .then(v=>window.__pnResult={{ok:v}},e=>window.__pnResult={{err:String(e)}})}}""")
        r = result()
        check('K arrives at the representative point', 'ok' in r and r['ok']['name'] == 'Test substation' and km(centre(), [r['ok']['lon'], r['ok']['lat']]) < 0.01, r)
        check('K street-scale zoom', abs(ev('()=>window.__GRIDATLAS_V9_MAP__.getZoom()') - 16) < 1e-3)
        c_before = centre()
        ev(f"()=>{{window.__pnResult=null;{PN}.flight.flyToSubstation({{name:'No coordinate'}}).then(v=>window.__pnResult={{ok:v}},e=>window.__pnResult={{err:String(e)}})}}")
        r = result(5000)
        check('K no coordinate -> refused, map not moved', 'err' in r and 'no coordinate' in r['err'] and centre() == c_before, r)

        # G: fly to anywhere from the sheet
        page.locator('#pilotnav-toggle').click()
        expect(page.locator('#pilotnav-view')).to_be_visible()
        page.locator('#pilotnav-where').fill('TQ 30080 80000')
        page.locator('#pilotnav-go').click()
        page.wait_for_function("()=>/Helmert/.test(document.querySelector('#pilotnav-status').textContent)", timeout=40000)
        check('G grid reference arrival', km(centre(), [-0.12719, 51.50398]) < 0.01, centre())
        page.locator('#pilotnav-where').fill('Didcot')
        page.locator('#pilotnav-go').click()
        check('G place goes to GridAtlas search', ev("()=>document.querySelector('#search-input').value") == 'Didcot')

        # H: phone exclusivity / no overlap
        nav0 = nav_state()
        page.locator('#satnav-toggle').click()
        page.wait_for_timeout(700)
        both = ev("""()=>{const a=document.querySelector('#pilotnav-view'),b=document.querySelector('#satnav-compact');
            const v=e=>e&&!e.hidden&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().height>0;
            if(!v(a)||!v(b))return {overlap:false,a:v(a),b:v(b)};
            const r=a.getBoundingClientRect(),s=b.getBoundingClientRect();
            return {overlap:!(r.right<=s.left||s.right<=r.left||r.bottom<=s.top||s.bottom<=r.top),a:true,b:true}}""")
        check('H PILOT and SatNav panels never overlap', both['overlap'] is False, both)
        if width < 700:
            check('H phone: opening SatNav closed PILOT', both['a'] is False, both)
        check('H SatNav state unchanged by panel switching', nav_state() == nav0)
        check('H at most one GPS watch, never stopped', nav_state()['starts'] == [1] and nav_state()['stops'] == [])
        check('one map canvas at the end', ev("()=>document.querySelectorAll('canvas.maplibregl-canvas').length") == 1)
        check('no page errors', not errors, errors)
    return log


if __name__ == '__main__':
    results = []
    with sync_playwright() as p:
        engines = [p.chromium] + ([p.webkit] if os.environ.get('PILOTNAV_WEBKIT') else [])
        for engine in engines:
            browser = engine.launch()
            try:
                for w, h in [(390, 844), (844, 390), (1366, 768), (1920, 1080)]:
                    res = run(browser, w, h)
                    res['engine'] = engine.name
                    results.append(res)
                    print('PILOTNAV-M3 PASS', engine.name, res['viewport'], len(res['checks']), 'checks', flush=True)
                res = run(browser, 390, 844, reduced=True)
                res['engine'] = engine.name
                results.append(res)
                print('PILOTNAV-M3 PASS', engine.name, 'reduced-motion 390x844', len(res['checks']), 'checks', flush=True)
            finally:
                browser.close()
    print(json.dumps({'generation': generation, 'runs': len(results), 'checks': sum(len(r['checks']) for r in results)}))
