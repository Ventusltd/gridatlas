#!/usr/bin/env python3
"""Browser conformance test for the Grid Highway navigate preview (generation 202612061500), CONTRACT.md section 9.

Serves this checkout locally, opens atlas/v/202612061500/ in Chromium (390x844, touch) and checks window.gridatlas
against the contract: API shape, record key order, start/arrive seq pairing, UNKNOWN_TARGET without camera movement,
supersede -> ABORTED, coordinate / OS grid ref / easting,northing targets, postcode offline -> UNAVAILABLE, reduced
motion, hand-off URL round trip, incoming highway link, step along the inferred graph, "kV unknown" readout and the
honesty label.

Network: nothing external is contacted. MapLibre 3.6.2 is served from a local copy (GRIDNAV_LOCAL_VENDOR, a directory
holding maplibre-gl.js/.css; the sandbox blocks the CDN), the basemap style is a blank dark style, api.postcodes.io is
answered from a fixture (or aborted to test UNAVAILABLE) and every other external host is aborted.

Run: GRIDNAV_LOCAL_VENDOR=<dir> python3 tools/gridnav/gridnav-browser.py
"""
import functools, http.server, json, os, socketserver, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
GEN = '202612061500'
VENDOR = os.environ.get('GRIDNAV_LOCAL_VENDOR', '')
BLANK = {'version': 8, 'sources': {}, 'layers': [{'id': 'bg', 'type': 'background', 'paint': {'background-color': '#000'}}]}
FAILS = []


def check(name, cond, info=''):
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  {info}'))
    if not cond:
        FAILS.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = functools.partial(Quiet, directory=str(ROOT))
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}/'


def routes(ctx, origin, postcodes_up=True):
    def handle(route):
        u = route.request.url
        if u.startswith(origin):
            return route.continue_()
        if 'maplibre-gl@3.6.2/dist/maplibre-gl.js' in u and VENDOR:
            return route.fulfill(path=os.path.join(VENDOR, 'maplibre-gl.js'), content_type='text/javascript')
        if 'maplibre-gl@3.6.2/dist/maplibre-gl.css' in u and VENDOR:
            return route.fulfill(path=os.path.join(VENDOR, 'maplibre-gl.css'), content_type='text/css')
        if 'basemaps.cartocdn.com' in u and u.endswith('.json'):
            return route.fulfill(json=BLANK)
        if 'api.postcodes.io/postcodes/' in u:
            if not postcodes_up:
                return route.abort()
            if u.rstrip('/').upper().endswith('SW1A1AA'):
                return route.fulfill(json={'status': 200, 'result': {'postcode': 'SW1A 1AA', 'latitude': 51.501009, 'longitude': -0.141588}})
            return route.fulfill(status=404, json={'status': 404, 'error': 'Postcode not found'})
        return route.abort()
    ctx.route('**/*', handle)


def boot(page, url):
    page.goto(url, wait_until='domcontentloaded')
    page.wait_for_function("() => window.gridatlas && window.__GRIDATLAS_V9_MAP__ && window.__GRIDATLAS_V9_MAP__.loaded()", timeout=90000)
    page.wait_for_function("() => window.gridatlas.status().model === 'ready'", timeout=60000)


NAV = """async ([t, o]) => {
  const g = window.gridatlas, ev = [];
  const f = n => d => ev.push([n, d.seq, d.reason || null]);
  const fs = f('start'), fa = f('arrive'), fb = f('abort');
  g.on('navigate:start', fs); g.on('navigate:arrive', fa); g.on('navigate:abort', fb);
  const m = window.__GRIDATLAS_V9_MAP__, c0 = m.getCenter();
  let out;
  try { const r = await g.navigate(t, o || { speed: 'hyper' }); out = { ok: true, r: JSON.parse(JSON.stringify(r)), keys: Object.keys(r) }; }
  catch (e) { out = { ok: false, code: e.code, name: e.name, msg: e.message }; }
  g.off('navigate:start', fs); g.off('navigate:arrive', fa); g.off('navigate:abort', fb);
  const c1 = m.getCenter();
  out.ev = ev; out.moved = Math.abs(c1.lat - c0.lat) + Math.abs(c1.lng - c0.lng) > 1e-9; out.zoom = m.getZoom(); out.center = [c1.lat, c1.lng];
  return out;
}"""


def main():
    if not VENDOR:
        print('SKIP: set GRIDNAV_LOCAL_VENDOR to a directory with maplibre-gl.js 3.6.2 (the CDN is blocked here)')
        return 0
    srv, origin = serve()
    url = origin + f'atlas/v/{GEN}/'
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True)
        routes(ctx, origin)
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        boot(page, url)
        api = page.evaluate("() => { const g = window.gridatlas; return { v: g.version, app: g.app, fns: ['navigate','here','step','handoff','on','off'].every(k => typeof g[k] === 'function'), core: g.core.version, frozen: Object.isFrozen(g) }; }")
        check('1 API shape', api == {'v': '1', 'app': 'gridatlas', 'fns': True, 'core': '1.0.0', 'frozen': True}, api)

        r = page.evaluate(NAV, ['sub:sundon-substation-400', {'speed': 'hyper'}])
        check('3 known sub resolves', r['ok'] and r['r']['id'] == 'sub:sundon-substation-400' and r['r']['kv'] == 400, r)
        check('3 record key order', r.get('keys', [])[:8] == ['id', 'name', 'kind', 'kv', 'lat', 'lon', 'neighbours', 'source'], r.get('keys'))
        check('3 start then arrive, same seq', [e[0] for e in r['ev']] == ['start', 'arrive'] and r['ev'][0][1] == r['ev'][1][1], r['ev'])
        check('3 arrival block', r['ok'] and r['r']['arrival']['via'] == 'arc' and r['r']['arrival']['durationMs'] > 0, r.get('r'))
        check('3 inferred neighbours known for Sundon', r['ok'] and isinstance(r['r']['neighbours'], list) and len(r['r']['neighbours']) > 0, r.get('r'))

        r = page.evaluate(NAV, ['sub:does-not-exist', None])
        check('4 unknown id rejects UNKNOWN_TARGET, no move, no event', not r['ok'] and r['code'] == 'UNKNOWN_TARGET' and not r['moved'] and r['ev'] == [], r)

        r = page.evaluate("""async () => {
          const g = window.gridatlas, ab = [];
          const fb = d => ab.push(d.reason); g.on('navigate:abort', fb);
          const a = g.navigate('sub:cottam-substation-400', { speed: 'normal' }).then(() => 'resolved', e => e.code);
          await new Promise(r => setTimeout(r, 300));
          const b = g.navigate({ lat: 51.5, lon: -0.1 }, { speed: 'hyper' }).then(r => r.kind, e => 'rej ' + e.code);
          const out = { a: await a, b: await b, ab }; g.off('navigate:abort', fb); return out; }""")
        check('5 supersede: first ABORTED/superseded, second resolves', r == {'a': 'ABORTED', 'b': 'point', 'ab': ['superseded']}, r)

        for t in [{'lat': 51.5, 'lon': -0.1}, 'TQ 30 80', '530000, 180000']:
            r = page.evaluate(NAV, [t, {'speed': 'hyper'}])
            check(f'6 {t!r} -> point', r['ok'] and r['r']['kind'] == 'point', r)

        r = page.evaluate(NAV, ['SW1A 1AA', {'speed': 'hyper'}])
        check('postcode via fixture', r['ok'] and abs(r['r']['lat'] - 51.501009) < 1e-6, r)
        r = page.evaluate(NAV, ['Iron Acton', {'speed': 'hyper'}])
        check('name resolves (Iron Acton)', r['ok'] and r['r']['id'] == 'sub:iron-acton-substation-275', r)

        # 9 hand-off round trip
        h = page.evaluate("""async () => { await window.gridatlas.navigate('sub:sundon-substation-400', { speed: 'hyper' });
          const u = window.gridatlas.handoff(); const d = window.gridatlas.core.decodeParams(new URL(u).search);
          return { u, d, here: window.gridatlas.here() }; }""")
        d = h['d']
        check('9 handoff targets Drone View', h['u'].startswith('https://code.globalgrid2050.com/explore-code/pilot/?'), h['u'])
        check('9 handoff decodes to node, place, all layers, highway', d['node'] == 'sub:sundon-substation-400' and d['failures'] == []
              and abs(d['lat'] - h['here']['lat']) < 1e-5 and abs(d['lon'] - h['here']['lon']) < 1e-5 and d['mode'] == 'highway'
              and len(d['layers']) == 7, d)
        check('9 url updated on arrival', 'node=sub%3Asundon-substation-400' in page.url or 'node=sub:sundon-substation-400' in page.url, page.url)

        # step along the inferred highway
        r = page.evaluate("async () => { try { const r = await window.gridatlas.step(1, { speed: 'hyper' }); return { ok: true, id: r.id, via: r.arrival.via }; } catch (e) { return { ok: false, code: e.code, msg: e.message }; } }")
        check('step +1 moves to a connected node', r['ok'] and r['via'] == 'network', r)

        # UI: HWY control in the dock, honesty label, readout wording
        page.click('#gridnav-toggle')
        ui = page.evaluate("""() => { const s = document.getElementById('gridnav-sheet');
          return { open: !s.hidden, honest: s.textContent.includes('Illustrative network model from public data. Not live telemetry, not a connection study.'),
                   drone: [...s.querySelectorAll('button')].some(b => b.textContent === 'Open in Drone View (3D)'),
                   inDock: !!document.querySelector('#g203-native-dock #gridnav-toggle') }; }""")
        check('10 sheet, honesty label, Drone View action', ui['open'] and ui['honest'] and ui['drone'], ui)
        check('HWY control sits in the existing dock', ui['inDock'], ui)
        page.evaluate("() => window.gridatlas.navigate({ id: 'sub:test-unknown-kv', lat: 52, lon: -1, kind: 'substation', kv: 0 }, { speed: 'hyper' })")
        txt = page.inner_text('#gridnav-sheet .gn-read')
        check('10 kv null/0 reads "kV unknown", never 0 kV', 'kV unknown' in txt and '0 kV' not in txt, txt)
        page.fill('#gridnav-sheet input[type=search]', 'Nowhereville Substation Xyz')
        page.click('#gridnav-sheet form button[type=submit]')
        page.wait_for_timeout(500)
        check('GO sheet error wording', page.inner_text('#gridnav-sheet .gn-msg') == 'Not found in this network model.', page.inner_text('#gridnav-sheet .gn-msg'))
        page.check('#gridnav-sheet input[type=checkbox]')
        lay = page.evaluate("() => ['400','275','132','66','subs'].map(id => !!document.querySelector('input[data-layer-id=\"' + id + '\"]')?.checked)")
        check('Highway mode turns grid layers on', all(lay), lay)
        check('no page errors', not errors, errors[:3])
        ctx.close()

        # 7 postcode provider offline -> UNAVAILABLE
        ctx = b.new_context(viewport={'width': 390, 'height': 844})
        routes(ctx, origin, postcodes_up=False)
        page = ctx.new_page(); boot(page, url)
        r = page.evaluate(NAV, ['SW1A 1AA', None])
        check('7 postcode offline -> UNAVAILABLE', not r['ok'] and r['code'] == 'UNAVAILABLE' and not r['moved'], r)
        ctx.close()

        # 8 reduced motion + incoming highway link from Drone View
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
        routes(ctx, origin)
        page = ctx.new_page()
        link = url + '?latitude=53.300747&longitude=-0.781375&zoom=12&node=sub%3Acottam-substation-400&layers=all&mode=highway&source_app=pilot'
        page.goto(link, wait_until='domcontentloaded')
        page.wait_for_function("() => window.gridatlas && window.gridatlas.here() && window.gridatlas.here().id === 'sub:cottam-substation-400'", timeout=90000)
        inc = page.evaluate("() => { const m = window.__GRIDATLAS_V9_MAP__, c = m.getCenter(); return { lat: c.lat, lon: c.lng, zoom: m.getZoom(), hw: window.gridatlas.highway(), url: location.search }; }")
        check('incoming highway link lands on node at the link zoom', abs(inc['lat'] - 53.3007473) < 1e-5 and abs(inc['zoom'] - 12) < 0.02 and inc['hw'], inc)
        r = page.evaluate("""async () => { let sync = true; const p = window.gridatlas.navigate({ lat: 52.2, lon: 0.12 }); const s = sync; sync = false;
          const r = await p; return { d: r.arrival.durationMs, s }; }""")
        check('8 reduced motion: durationMs 0, still async', r['d'] == 0 and r['s'] is True, r)
        ctx.close()
        b.close()
    srv.shutdown()
    print(('FAILED: ' + ', '.join(FAILS)) if FAILS else 'ALL PASS')
    return 1 if FAILS else 0


if __name__ == '__main__':
    sys.exit(main())
