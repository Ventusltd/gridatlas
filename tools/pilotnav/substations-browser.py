"""PILOTNAV V9.224 (HOMING-46, M2): find substations by postcode, town or name; navigate or fly.
Simulated browser with FIXED geocoder responses (postcodes.io and Nominatim are routed; nothing reaches them).
NOT physical-device evidence and NOT acceptance.

Requires the preview server (node tools/satnav/serve.mjs <port>) serving a composition with pilotnav-substations
(+ pilotnav-flight for "Fly there"). Env: ORIENT_GENERATION (required), PILOTNAV_PORT (default 8873),
ORIENT_BROWSER (chromium|webkit), PILOTNAV_VIEWPORTS (default "390x844,1366x768").

Scenarios per viewport:
 A  postcode WITH A SPACE ("ox11 7ay") -> GridAtlas gazetteer requests /postcodes/OX117AY -> choose it -> nearest
    substations: rows equal the neon engine's nearestSubstations km bit for bit; voltage text; bearing; captions.
 B  Navigate on a row -> it is the single SatNav TO (getEndpoints) and a satnav:pins event fired; no GPS watch started.
 C  Fly there on a row -> pilotnav flight holds the camera lease, arrives over the substation, follow stays off.
 D  unknown town -> GridAtlas's honest "no match", and NO failure note (nothing failed).
 E  geocoder failure (postcodes.io 503, Nominatim unreachable) -> an explicit "Location search failed" message.
 F  substation by name ("Didcot Substation") -> "Substations named" lane; Navigate sets that TO.
 G  one map canvas; no page error.
"""
import json
import os
import sys
from playwright.sync_api import expect, sync_playwright

generation = os.environ['ORIENT_GENERATION']
port = os.environ.get('PILOTNAV_PORT', '8873')
site = f'http://127.0.0.1:{port}/atlas/v/{generation}/'
viewports = [tuple(map(int, v.split('x'))) for v in os.environ.get('PILOTNAV_VIEWPORTS', '390x844,1366x768').split(',')]
S = "document.querySelector('#satnav-compact')?.satnavSurvey"
PN = "document.querySelector('#pilotnav-substations')?.pilotnavSubstations"
DIDCOT_PC = {'postcode': 'OX11 7AY', 'longitude': -1.2412, 'latitude': 51.6094, 'admin_district': 'Vale of White Horse', 'region': 'South East'}
DIDCOT_SUB = [-1.2591979, 51.6256467]


def run(browser, width, height):
    log = {'viewport': f'{width}x{height}', 'checks': {}, 'detail': {}}
    chk = log['checks']
    mode = {'geo': 'ok'}
    requests = []
    ctx = browser.new_context(viewport={'width': width, 'height': height}, has_touch=True, is_mobile=width < 700)

    def postcodes(route):
        url = route.request.url
        requests.append(url)
        if mode['geo'] == 'down':
            return route.fulfill(status=503, json={'status': 503, 'error': 'Service unavailable'})
        if '/postcodes/OX117AY' in url:
            return route.fulfill(json={'status': 200, 'result': DIDCOT_PC}, headers={'access-control-allow-origin': '*'})
        if '/places' in url:
            return route.fulfill(json={'status': 200, 'result': []}, headers={'access-control-allow-origin': '*'})
        return route.fulfill(status=404, json={'status': 404, 'error': 'Not found'}, headers={'access-control-allow-origin': '*'})

    def nominatim(route):
        requests.append(route.request.url)
        if mode['geo'] == 'down':
            return route.abort('internetdisconnected')
        return route.fulfill(json=[], headers={'access-control-allow-origin': '*'})

    ctx.route('https://api.postcodes.io/**', postcodes)
    ctx.route('https://nominatim.openstreetmap.org/**', nominatim)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(site, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(f"()=>{S}?.getMap?.()?.getLayer('l-sat')&&{PN}&&window.__GRIDATLAS_PLACE_SEARCH__?.ready&&document.getElementById('search-results')?.dataset.pnsHooked", timeout=120000)
    ev = page.evaluate
    box = page.locator('#search-input')

    def search(text, enter=True):
        box.click()
        box.fill('')
        box.fill(text)
        if enter:
            box.press('Enter')

    # A postcode with a space
    search('ox11 7ay')
    item = page.locator('#search-results .search-result-item[data-location-kind="postcode"]').first
    expect(item).to_be_visible(timeout=20000)
    chk['A gazetteer asked postcodes.io for the compact postcode'] = any('/postcodes/OX117AY' in u for u in requests)
    item.click()
    page.wait_for_function(f"()=>{PN}.state().last?.action==='nearest'", timeout=30000)
    got = ev(f"()=>{PN}.state().last")
    engine = ev("""async a=>{const root=new URL('../../../',location.href);const F=await import(new URL('tools/pilotnav/substation-finder.mjs',root));
        const m=window.__GRIDATLAS_NEON_LINKS__.measure;const r=await fetch(new URL('data/grid_substations.geojson',document.baseURI),{cache:'force-cache'});
        const list=F.buildSubstationList((await r.json()).features,m);return m.nearestSubstations(a[0],a[1],list).map(s=>({km:s.km,name:s.name}));}""", [DIDCOT_PC['longitude'], DIDCOT_PC['latitude']])
    log['detail']['nearest'] = got
    chk['A nearest rows equal the engine nearestSubstations bit for bit'] = got['state'] == 'READY' and [r['km'] for r in got['rows']] == [e['km'] for e in engine] and len(got['rows']) == 5
    chk['A every row has a voltage text (kV or unknown) and a bearing'] = all((r['kvText'] == 'unknown' or r['kvText'].endswith('kV')) and r['bearingDeg'] is not None for r in got['rows'])
    cap = page.locator('#pilotnav-substations [data-pns-cap]').text_content() or ''
    chk['A captions: straight-line, scope, origin, postcode precision'] = all(s in cap for s in ('Straight-line distance', '33 kV and above', 'GridAtlas search returned', 'Approximate postcode'))
    rows = page.locator('#pilotnav-substations li')
    chk['A sheet visible with 5 rows'] = rows.count() == 5 and page.locator('#pilotnav-substations').is_visible()
    small = ev("()=>[...document.querySelectorAll('#pilotnav-substations button')].filter(b=>b.offsetParent&&(b.getBoundingClientRect().height<44)).length")
    chk['A touch targets at least 44 px'] = small == 0

    # B Navigate
    ev(f"()=>{{window.__pnsPins=0;document.querySelector('#satnav-compact').addEventListener('satnav:pins',()=>window.__pnsPins++);}}")
    first = got['rows'][0]
    rows.nth(0).locator('[data-pns-action="navigate"]').click()
    page.wait_for_timeout(1500)  # let a refused location settle; the message must match the final state
    nav = ev(f"()=>({{ends:{S}.getEndpoints(),pins:{S}.getPins().length,events:window.__pnsPins,tracking:{S}.isTracking(),msg:document.querySelector('#pilotnav-substations [data-pns-msg]').textContent}})")
    want = ev(f"()=>{PN}.state().last.at")
    log['detail']['navigate'] = nav
    chk['B Navigate makes it the single SatNav TO'] = nav['ends'][1] == want and nav['events'] >= 1 and nav['tracking'] is False
    walk = ev("()=>({stop:!document.getElementById('satnav-walk-stop')?.hidden,tracking:document.querySelector('#satnav-compact').satnavSurvey.isTracking()})")
    log['detail']['walk'] = walk
    chk['B message names the substation, the straight-line rule, and the real guidance state'] = first['name'] in nav['msg'] and 'straight line' in nav['msg'] and (nav['msg'].startswith('Navigating') == bool(walk['stop']))

    # C Fly there (needs pilotnav-flight)
    if ev("()=>Boolean(window.__GRIDATLAS_PILOTNAV__?.flight)"):
        if not page.locator('#pilotnav-substations li').first.is_visible():
            ev(f"()=>{S}.setPanelOpen(true)")
        page.locator('#pilotnav-substations').evaluate('e=>e.open=true')
        target = got['rows'][1]
        page.locator('#pilotnav-substations li').nth(1).locator('[data-pns-action="fly"]').click()
        page.wait_for_timeout(250)
        holder = ev("()=>window.__GRIDATLAS_PILOTNAV__.camera.holder()")
        page.wait_for_function("()=>!window.__GRIDATLAS_V9_MAP__.isMoving()", timeout=60000)
        page.wait_for_timeout(300)
        fl = ev(f"()=>({{c:window.__GRIDATLAS_V9_MAP__.getCenter().toArray(),at:{PN}.state().last.at,following:{S}.isFollowing(),msg:document.querySelector('#pilotnav-substations [data-pns-msg]').textContent}})")
        log['detail']['fly'] = {'holder': holder, **fl}
        chk['C Fly there holds the one camera lease and arrives over the substation'] = holder == 'flight' and abs(fl['c'][0] - fl['at'][0]) < 1e-6 and abs(fl['c'][1] - fl['at'][1]) < 1e-6 and fl['following'] is False
        chk['C destination unchanged by flying'] = ev(f"()=>{S}.getEndpoints()[1]") == want
    else:
        chk['C pilotnav-flight composed (UNVERIFIED without it)'] = False

    # D unknown town
    search('Qwxzzyton')
    page.wait_for_function("()=>{const r=document.getElementById('search-results');return r.style.display==='block'&&!/^Searching/.test(r.textContent.trim())&&r.querySelector('[data-pns]');}", timeout=30000)
    page.wait_for_timeout(300)
    d = ev("()=>({text:document.getElementById('search-results').textContent,loc:document.querySelectorAll('#search-results [data-location-kind]').length,fail:!!document.querySelector('#search-results [data-pns=failure]')})")
    log['detail']['unknown'] = d
    chk['D unknown town: no location result, a plain "not found" (GridAtlas no-match or ours), no false failure note'] = d['loc'] == 0 and ('No REPD project, postcode, address or place match' in d['text'] or 'No town, place or postcode called "Qwxzzyton" was found.' in d['text']) and not d['fail']

    # E geocoder failure
    mode['geo'] = 'down'
    search('Didcotshire')
    page.wait_for_function("()=>document.querySelector('#search-results [data-pns=failure]')", timeout=30000)
    e = ev("()=>document.querySelector('#search-results [data-pns=failure]').textContent")
    log['detail']['failure'] = e
    chk['E geocoder failure is said plainly, never a silent zero'] = e.startswith('Location search failed') and 'postcodes.io' in e and 'Nominatim' in e
    mode['geo'] = 'ok'

    # F substation by name
    search('Didcot Substation', enter=False)
    lane = page.locator('#search-results [data-pns="names"] [data-pns-substation="Didcot Substation"]').first
    expect(lane).to_be_visible(timeout=30000)
    kvline = lane.text_content() or ''
    lane.locator('[data-pns-action="navigate"]').click()
    page.wait_for_timeout(300)
    to = ev(f"()=>{S}.getEndpoints()[1]")
    log['detail']['named'] = {'text': kvline, 'to': to}
    chk['F name lane shows voltage and Navigate sets that TO'] = '400 / 132 kV' in kvline and to is not None and abs(to[0] - DIDCOT_SUB[0]) < 1e-9 and abs(to[1] - DIDCOT_SUB[1]) < 1e-9

    chk['G one map canvas, no page error'] = ev("()=>document.querySelectorAll('canvas.maplibregl-canvas').length") == 1 and not errors
    log['errors'] = errors[:5]
    ctx.close()
    return log


with sync_playwright() as p:
    engine_name = os.environ.get('ORIENT_BROWSER', 'chromium')
    browser = getattr(p, engine_name).launch()
    failures = []
    for w, h in viewports:
        try:
            log = run(browser, w, h)
        except Exception as error:
            log = {'viewport': f'{w}x{h}', 'checks': {'harness completed': False}, 'error': str(error)[:900]}
        print('PILOTNAV M2 substations', engine_name, generation, json.dumps(log), flush=True)
        failures += [(log['viewport'], k) for k, v in log['checks'].items() if not v]
    browser.close()
    print(('PASS' if not failures else 'FAIL'), 'PILOTNAV M2 substations', engine_name, generation, json.dumps(failures), flush=True)
    sys.exit(0 if not failures else 1)
