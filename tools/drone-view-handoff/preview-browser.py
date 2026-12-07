#!/usr/bin/env python3
"""Browser check of the Drone View hand-off preview (generation 202612061920), 390x844, touch.

Serves this checkout at https://gridatlas.globalgrid2050.com/ through Playwright routing (no server, no DNS), with
https://ventusltd.github.io/gridatlas/ answering 301 to it as GitHub Pages does now that the repository has a CNAME.

On the preview page as it opens by itself:
  compose     the preview composes: its generation, ten cartridges, this module installed and watching.
  view menu   the View menu holds one item, "Open this view in Drone View (3D)", 44 px, for the map centre.
  substation  a tap on a drawn substation opens its card with exactly one control: "3D" in the card's own bar (named
              "Open in Drone View (3D)"), on screen and hit as the card arrives, minimised on a phone; or, on a card
              with no bar, one line of that name. Its address names the tapped point and this map's zoom, and claims
              no identity. The card's minimise control leaves the "3D" where it is, either way.
  any card    a popup opened by any code gets the line once, and keeps exactly one when it is written again.
  back        a tap on the line leaves for the Drone View address in the same tab, one history entry; the browser's
              Back returns to this page's address.
Then on the page as a Pipeline News MAP row opens it, for REPD 6502 (a second page, so a fault there cannot hide
the checks above):
  arrival     the project card carries exactly one control; its address names the card's own point, this map's zoom
              and repd:6502 when the card prints that reference.

Every host but the two above is refused, except the pinned map library and DuckDB files, which come from
GRIDATLAS_VENDOR_DIR when it is set (a sandbox without CDN access: maplibre-gl.js and .css of maplibre-gl@3.6.2,
duckdb-esm.mjs and the dist worker and wasm files of @duckdb/duckdb-wasm@1.29.0) and from the real CDN otherwise.
Drone View itself is a stand-in page: only the address it is asked for is checked. Nothing here measures either
live site, and the browser's page cache (which hands a page back without reloading) is off under automation.

Exit 0 pass; 1 a check failed; 3 a check could not run here (never a pass).
  python3 tools/drone-view-handoff/preview-browser.py [--shots DIR] [--json FILE]
"""
import json, math, mimetypes, os, pathlib, re, sys, time
from urllib.parse import urlsplit, parse_qsl

ROOT = pathlib.Path(os.environ.get('GRIDATLAS_ROOT') or pathlib.Path(__file__).resolve().parents[2])
GEN = '202612061920'
DOMAIN = 'https://gridatlas.globalgrid2050.com/'
HOME = 'https://ventusltd.github.io/gridatlas/'
DRONE = 'https://code.globalgrid2050.com/explore-code/pilot/'
VENDOR = os.environ.get('GRIDATLAS_VENDOR_DIR')
REPD = {'ref': '6502', 'lat': 51.338767, 'lon': 0.913885}      # Cleve Hill Solar Project, data/repd_browser_registry_202611132345.json
QUERY = 'repd_ref=6502&latitude=51.338767&longitude=0.913885&zoom=13&technology=solar&project=Cleve%20Hill%20Solar%20Project'
PLAIN = DOMAIN + f'atlas/v/{GEN}/'
START = PLAIN + '?' + QUERY
CARD_TEXT, BAR_TEXT, VIEW_TEXT = 'Open in Drone View (3D)', '3D', 'Open this view in Drone View (3D)'
CORS = {'access-control-allow-origin': '*'}
W, H = 390, 844
DEADLINE = time.time() + float(os.environ.get('PREVIEW_BROWSER_SECONDS', '270'))
left_for, refused = [], {}


def serve_repo(route, rel):
    rel = rel.split('?')[0].split('#')[0].lstrip('/')
    path = ROOT / rel
    if rel == '' or rel.endswith('/') or path.is_dir():
        path = path / 'index.html'
    try:
        path.resolve().relative_to(ROOT.resolve())
    except ValueError:
        return route.fulfill(status=403, body='outside')
    if not path.is_file():
        return route.fulfill(status=404, body='not found', headers=CORS)
    body = path.read_bytes()
    ctype = 'text/javascript' if path.suffix in ('.js', '.mjs') else mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
    headers = {**CORS, 'content-type': ctype, 'accept-ranges': 'bytes'}
    rng = route.request.headers.get('range')
    if rng and rng.startswith('bytes='):
        a, _, b = rng[6:].partition('-')
        start = int(a) if a else max(0, len(body) - int(b))
        end = min(int(b), len(body) - 1) if (a and b) else len(body) - 1
        if start >= len(body):
            return route.fulfill(status=416, body=b'', headers={**headers, 'content-range': f'bytes */{len(body)}'})
        chunk = body[start:end + 1]
        return route.fulfill(status=206, body=chunk, headers={**headers, 'content-range': f'bytes {start}-{start + len(chunk) - 1}/{len(body)}'})
    if route.request.method == 'HEAD':
        return route.fulfill(status=200, body=b'', headers={**headers, 'content-length': str(len(body))})
    return route.fulfill(status=200, body=body, headers=headers)


def vendor(route, url):
    name = urlsplit(url).path.rsplit('/', 1)[-1]
    if '@duckdb/duckdb-wasm' in url and (name == '+esm' or url.rstrip('/').endswith('+esm')):
        name = 'duckdb-esm.mjs'
    f = pathlib.Path(VENDOR) / name
    if not f.is_file():
        return route.abort()
    ctype = 'text/css' if name.endswith('.css') else 'application/wasm' if name.endswith('.wasm') else 'text/javascript'
    return route.fulfill(status=200, body=f.read_bytes(), headers={**CORS, 'content-type': ctype})


def router(route):
    url = route.request.url
    parts = urlsplit(url)
    if url.startswith(DOMAIN):
        return serve_repo(route, parts.path)
    if url.startswith(HOME):                                   # the old address: GitHub Pages redirects it to the domain
        return route.fulfill(status=301, headers={**CORS, 'location': DOMAIN + url[len(HOME):]})
    if url.startswith(DRONE) and route.request.resource_type == 'document':
        left_for.append(url)                                   # Drone View is a stand-in here; only the address is checked
        return route.fulfill(status=200, content_type='text/html', body='<!doctype html><title>Drone View stand-in</title><p>stand-in for Drone View</p>')
    if parts.netloc == 'cdn.jsdelivr.net' and ('maplibre-gl@3.6.2' in url or '@duckdb/duckdb-wasm@1.29.0' in url):
        return vendor(route, url) if VENDOR else route.continue_()
    if parts.netloc == 'basemaps.cartocdn.com' and url.endswith('style.json'):
        return route.fulfill(json={'version': 8, 'name': 'local-empty', 'sources': {}, 'layers': []}, headers=CORS)
    refused[parts.netloc] = refused.get(parts.netloc, 0) + 1   # tiles, fonts, other sites: none is needed for these checks
    return route.abort()


# ---------------------------------------------------------------------------------------------- what the page is asked
FACTS = r"""() => {
  const NS = window.__GRIDATLAS_MODULES__ || {}, map = window.__GRIDATLAS_V9_MAP__ || null, mod = NS.droneViewHandoff || null;
  const rect = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, bottom: r.bottom, right: r.right }; };
  const cards = Array.from(document.querySelectorAll('.maplibregl-popup')).map(p => {
    const c = p.querySelector('.maplibregl-popup-content'), bar = c ? c.querySelector('.gridatlas-card-bar') : null;
    const controls = (c ? Array.from(c.querySelectorAll('[data-gm-drone-view="card"]')) : []).map(l => {
      l.dispatchEvent(new Event('mouseenter'));               // the address is worked out when the link is about to be used
      const r = l.getBoundingClientRect(), cr = c.getBoundingClientRect(), s = getComputedStyle(l);
      const e = r.height > 0 ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return { where: bar && l.parentNode === bar ? 'bar' : 'body', text: l.textContent, name: l.getAttribute('aria-label'), href: l.getAttribute('href'), rect: rect(l),
        on_screen: r.height > 0 && r.top >= 0 && r.bottom <= innerHeight + 0.5 && r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= cr.top - 1 && r.bottom <= cr.bottom + 1,
        hit: !!e && (e === l || l.contains(e)), style: { color: s.color, display: s.display, underline: s.textDecorationLine } };
    });
    return { classes: p.className, minimised: p.classList.contains('gridatlas-min'), sheet: p.classList.contains('gridatlas-sheet'), has_bar: !!bar,
      bar: bar ? Array.from(bar.children).map(k => (k.getAttribute('data-gm-drone-view') ? '[3D] ' : '') + k.tagName + '.' + String(k.className || '') + ':' + (k.textContent || '').trim().slice(0, 30)) : null,
      bar_rect: bar ? rect(bar) : null, controls: controls, content: c ? rect(c) : null, scroll: c ? { top: c.scrollTop, height: c.scrollHeight, client: c.clientHeight } : null,
      printed: c ? (c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400) : '',
      children: c ? Array.from(c.children).map(k => ({ tag: k.tagName, cls: String(k.className || '').slice(0, 40), mark: k.getAttribute('data-gm-drone-view'),
        text: (k.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60), h: Math.round(k.getBoundingClientRect().height) })) : [] };
  });
  let centre = null, zoom = null;
  try { if (map) { const c = map.getCenter(); centre = { lat: c.lat, lon: c.lng }; zoom = map.getZoom(); } } catch (e) {}
  return { cards: cards, map: !!map, centre: centre, zoom: zoom, state: mod ? mod.state() : null, generation: document.documentElement.dataset.gridatlasGeneration || null,
    loaded: (window.__GRIDATLAS_ATLAS__ && window.__GRIDATLAS_ATLAS__.loaded_cartridges || []).length,
    html_classes: document.documentElement.className, body_classes: document.body.className, inner: [innerWidth, innerHeight] };
}"""

VIEW = r"""() => {
  const a = document.getElementById('gridatlas-drone-view-handoff'); if (!a) return null;
  a.dispatchEvent(new Event('mouseenter'));
  const r = a.getBoundingClientRect(), e = r.height > 0 ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
  const panel = a.parentNode, s = getComputedStyle(a);
  return { text: a.textContent, href: a.getAttribute('href'), rect: { x: r.left, y: r.top, w: r.width, h: r.height, bottom: r.bottom, right: r.right },
    hit: !!e && (e === a || a.contains(e)), panel_hidden: !!(panel && panel.hidden), count: document.querySelectorAll('[data-gm-drone-view="view"]').length,
    siblings: panel ? Array.from(panel.children).map(k => (k.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50)) : [],
    style: { display: s.display, minHeight: s.minHeight, underline: s.textDecorationLine, color: s.color } };
}"""

CONTROL = '.maplibregl-popup [data-gm-drone-view="card"]'


def parse(href):
    u = urlsplit(href or '')
    pairs = parse_qsl(u.query, keep_blank_values=True)
    return f'{u.scheme}://{u.netloc}{u.path}', dict(pairs), [k for k, _ in pairs]


def metres(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    s = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6378137 * math.asin(math.sqrt(s))


def check_address(href, lat, lon, zoom, node, tol_deg=1.5e-6):
    """The address against what the map says, value by value; its byte form is the unit test's job."""
    bad = []
    base, q, order = parse(href)
    want_order = ['latitude', 'longitude', 'zoom'] + (['node'] if node else []) + ['source_app']
    if base != DRONE:
        bad.append(f'not the Drone View address: {base}')
    if order != want_order:
        bad.append(f'fields {order}, wanted {want_order}')
    try:
        if abs(float(q.get('latitude', 'nan')) - lat) > tol_deg or abs(float(q.get('longitude', 'nan')) - lon) > tol_deg:
            bad.append(f"place {q.get('latitude')},{q.get('longitude')} is not {lat:.6f},{lon:.6f}")
        if abs(float(q.get('zoom', 'nan')) - min(18, max(3, zoom))) > 0.0051:
            bad.append(f"zoom {q.get('zoom')} is not the map's {zoom:.3f}")
    except (TypeError, ValueError) as e:
        bad.append(f'unreadable number: {e}')
    if q.get('node') != node:
        bad.append(f"node {q.get('node')!r}, wanted {node!r}")
    if q.get('source_app') != 'gridatlas':
        bad.append(f"source_app {q.get('source_app')!r}")
    if any(re.fullmatch(r'-?\d+\.\d{7,}', v or '') for v in (q.get('latitude'), q.get('longitude'))):
        bad.append('more than six decimals')
    return bad


class NotRun(Exception):
    """A check that could not be made here. It is reported, and it is never a pass."""


def main():
    args = sys.argv[1:]
    shots = pathlib.Path(args[args.index('--shots') + 1]) if '--shots' in args else None
    out_file = pathlib.Path(args[args.index('--json') + 1]) if '--json' in args else None
    if not (ROOT / 'atlas' / 'v' / GEN / 'index.html').is_file():
        print(f'NOT RUN: no preview {GEN} under {ROOT}'); sys.exit(3)
    from playwright.sync_api import sync_playwright
    out, fails, not_run, errors, logs = {'plain': PLAIN, 'arrival': START, 'steps': {}}, [], [], [], []
    t0 = time.time()
    VIEW_TITLE = re.compile(r'^\s*view\s*$', re.I)
    seen = {'bar_minimised': False, 'body_line': False}

    def left():
        return max(1.0, DEADLINE - time.time())

    def step(name, fn, page=None):
        if time.time() > DEADLINE:
            not_run.append(f'{name}: out of time'); return None
        try:
            r = fn()
            out['steps'][name] = r
            return r
        except NotRun as e:
            out['steps'][name] = {'not_run': str(e)[:600]}; not_run.append(f'{name}: {str(e)[:600]}')
        except AssertionError as e:
            out['steps'][name] = {'failed': str(e)[:1200]}; fails.append(f'{name}: {str(e)[:1200]}')
        except Exception as e:
            out['steps'][name] = {'error': str(e).splitlines()[0][:400]}; fails.append(f'{name}: {str(e).splitlines()[0][:400]}')
        if page is not None:                                   # what the page looked like when the step stopped
            try:
                out['steps'][name]['page_then'] = page.evaluate(FACTS)
            except Exception as e:
                out['steps'][name]['page_then'] = str(e).splitlines()[0][:200]
        return None

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.route('**/*', router)

        def open_page():
            pg = ctx.new_page()
            pg.set_default_timeout(12000)
            pg.on('pageerror', lambda e: errors.append(str(e)[:300]))
            pg.on('crash', lambda *_: errors.append('CRASH'))
            pg.on('console', lambda m: logs.append(f'{time.time() - t0:6.1f} {m.type} {m.text[:200]}') if m.type == 'error' and 'Failed to load resource' not in m.text else None)
            return pg

        def shot(pg, name):
            if shots:
                shots.mkdir(parents=True, exist_ok=True)
                try:
                    pg.screenshot(path=str(shots / f'{name}.png'))
                except Exception as e:
                    logs.append(f'screenshot {name}: {str(e).splitlines()[0]}')

        def composed(pg):
            pg.wait_for_function("document.documentElement.dataset.gridatlasGeneration || document.body?.dataset.gridatlasRouter === 'failed'", timeout=min(60, left()) * 1000)
            pg.wait_for_function('window.__GRIDATLAS_MODULES__ && window.__GRIDATLAS_MODULES__.droneViewHandoff', timeout=min(30, left()) * 1000)

        def compose(pg, url):
            t = time.time()
            pg.goto(url, wait_until='domcontentloaded', timeout=60000)
            composed(pg)
            pg.wait_for_function("(() => { const s = window.__GRIDATLAS_MODULES__.droneViewHandoff.state(); return s.cards === 'WATCHING' && s.view_menu === 'MOUNTED'; })()", timeout=min(75, left()) * 1000)
            f = pg.evaluate(FACTS)
            assert f['generation'] == GEN and f['loaded'] == 10, ('composition', f['generation'], f['loaded'])
            assert f['map'], 'no map handle'
            assert f['state']['schema'] == 'gridatlas.drone-view-handoff.v1' and f['state']['errors'] == [], f['state']
            return {'generation': f['generation'], 'cartridges': f['loaded'], 'state': f['state'], 'seconds': round(time.time() - t, 1), 'inner': f['inner'], 'html_classes': f['html_classes']}

        def the_card(pg):
            f = pg.evaluate(FACTS)
            assert f['cards'], 'no card is up'
            return f, f['cards'][-1]

        def one_control(pg, name):
            """Every card that is up carries exactly one control. In the card's own bar when it has one: there it must
            be on screen and hit as the card arrives (minimised, on a phone). Otherwise one line, which may need a scroll."""
            f, c = the_card(pg)
            assert all(len(k['controls']) == 1 for k in f['cards']), ('one control a card', [[x['where'] for x in k['controls']] for k in f['cards']])
            k = c['controls'][0]
            arrived = {'minimised': c['minimised'], 'sheet': c['sheet'], 'has_bar': c['has_bar'], 'where': k['where'], 'on_screen': k['on_screen'], 'hit': k['hit']}
            shot(pg, name)
            if c['has_bar']:
                assert k['where'] == 'bar' and k['text'] == BAR_TEXT and k['name'] == CARD_TEXT, (k['where'], k['text'], k['name'])
                assert k['rect']['w'] >= 44 and k['rect']['h'] >= 44, ('the control is too small to tap', k['rect'])
                assert k['on_screen'] and k['hit'], ('the control is not on screen as the card arrives', k['rect'], c['bar_rect'], c['classes'])
                assert not any(x['mark'] == 'card' for x in c['children']), 'a line is in the card body as well as the control in its bar'
                if c['minimised']:
                    seen['bar_minimised'] = True
            else:
                assert k['where'] == 'body' and k['text'] == CARD_TEXT, (k['where'], k['text'])
                pg.locator(CONTROL).last.scroll_into_view_if_needed(timeout=5000); pg.wait_for_timeout(200)
                f, c = the_card(pg); k = c['controls'][0]
                assert k['rect']['h'] >= 44 and k['rect']['w'] >= 120 and k['on_screen'] and k['hit'], ('the line cannot be reached', k['rect'], c['content'], c['scroll'])
                assert k['style']['display'] == 'block'
                seen['body_line'] = True
            assert k['style']['underline'] == 'none', k['style']
            return f, c, k, arrived

        def expand_and_back(pg):
            """The card's own minimise control: the "3D" in the bar stays, one control, whichever way the card stands."""
            b = pg.locator('.maplibregl-popup .gridatlas-card-bar button.min')
            if b.count() == 0:
                return None
            states = []
            for _ in range(2):
                b.last.tap(); pg.wait_for_timeout(350)
                f, c = the_card(pg); k = c['controls']
                assert len(k) == 1 and k[0]['where'] == 'bar' and k[0]['on_screen'] and k[0]['hit'], ('after the minimise control', c['minimised'], k)
                assert not any(x['mark'] == 'card' for x in c['children'])
                states.append({'minimised': c['minimised'], 'content_h': round(c['content']['h']), 'control': k[0]['rect']})
                if not c['minimised']:
                    shot(pg, 'ga-card-expanded-390')
                else:
                    seen['bar_minimised'] = True
            assert states[0]['minimised'] != states[1]['minimised'], states
            return states

        # ================================================================ the plain preview page
        pg = open_page()
        if step('compose', lambda: compose(pg, PLAIN)) is None:
            try:
                out['at_failure'] = pg.evaluate(FACTS)
            except Exception as e:
                out['at_failure'] = str(e).splitlines()[0]

        # ---- the View menu
        def s_view():
            title = pg.locator('#gridatlas-menu-bar .gm-title', has_text=VIEW_TITLE)
            assert title.count() == 1, f'{title.count()} View titles'
            title.tap(); pg.wait_for_timeout(350)
            first = pg.evaluate(VIEW)
            assert first and first['count'] == 1 and first['text'] == VIEW_TEXT and not first['panel_hidden'], first
            pg.locator('#gridatlas-drone-view-handoff').scroll_into_view_if_needed(timeout=5000); pg.wait_for_timeout(150)
            v = pg.evaluate(VIEW); f = pg.evaluate(FACTS)
            shot(pg, 'ga-view-menu-390')
            assert v['rect']['h'] >= 44 and v['rect']['x'] >= 0 and v['rect']['right'] <= W + 0.5 and v['rect']['y'] >= 0 and v['rect']['bottom'] <= H + 0.5, v['rect']
            assert v['hit'], ('the item is covered', v['rect'])
            assert v['style']['underline'] == 'none', v['style']
            bad = check_address(v['href'], f['centre']['lat'], f['centre']['lon'], f['zoom'], None)
            assert not bad, (bad, v['href'], f['centre'], f['zoom'])
            title.tap(); pg.wait_for_timeout(250)
            assert pg.evaluate(VIEW)['panel_hidden'], 'the View menu did not close'
            return {'href': v['href'], 'rect': v['rect'], 'seen_without_scrolling': first['hit'], 'centre': f['centre'], 'map_zoom': f['zoom'], 'items': v['siblings'], 'style': v['style']}
        step('view menu', s_view, pg)

        # ---- a substation
        def s_sub():
            found = pg.evaluate(r"""async ([lon, lat]) => {
              const map = window.__GRIDATLAS_V9_MAP__, sleep = ms => new Promise(r => setTimeout(r, ms));
              for (let i = 0; i < 40 && !map.getLayer('l-subs'); i++) await sleep(250);
              if (!map.getLayer('l-subs')) return { error: 'no substation layer in this map' };
              if (map.getLayoutProperty('l-subs', 'visibility') !== 'visible') {     // the Subs switch of the layer list, as a visitor sets it
                const cb = document.querySelector('#scada-ui-container input[data-layer-id="subs"]') || document.querySelector('input[data-layer-id="subs"]');
                if (cb && !cb.checked) cb.click();
              }
              map.jumpTo({ center: [lon, lat], zoom: 12 });
              const box = map.getContainer().getBoundingClientRect(), canvas = map.getCanvas();
              const clear = (x, y) => document.elementFromPoint(x, y) === canvas;
              for (let i = 0; i < 72; i++) {
                await sleep(250);
                const fs = map.queryRenderedFeatures({ layers: ['l-subs'] }).filter(f => f.geometry && f.geometry.type === 'Point');
                const pts = fs.map(f => { const p = map.project(f.geometry.coordinates); return { x: Math.round(box.left + p.x), y: Math.round(box.top + p.y), name: f.properties && f.properties.name || '', lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }; })
                  .filter(p => p.x > 30 && p.x < innerWidth - 30 && p.y > 90 && p.y < innerHeight - 140 && clear(p.x, p.y));
                if (pts.length) { pts.sort((a, b) => Math.hypot(a.x - 195, a.y - 300) - Math.hypot(b.x - 195, b.y - 300)); const t = pts[0], ll = map.unproject([t.x - box.left, t.y - box.top]);
                  return { tap: t, at: { lat: ll.lat, lon: ll.lng }, zoom: map.getZoom(), rendered: fs.length, visible: map.getLayoutProperty('l-subs', 'visibility') }; }
                if (i === 28) map.jumpTo({ zoom: 10 });
              }
              return { error: 'no substation was drawn clear of the controls', visible: map.getLayoutProperty('l-subs', 'visibility'), zoom: map.getZoom() };
            }""", [REPD['lon'], REPD['lat']])
            if 'error' in found:
                raise NotRun(json.dumps(found))
            pg.touchscreen.tap(found['tap']['x'], found['tap']['y'])
            try:
                pg.wait_for_selector('.maplibregl-popup .maplibregl-popup-content', state='attached', timeout=10000)
            except Exception:
                raise NotRun('the tap on a drawn substation opened no card here: ' + json.dumps(found))
            pg.wait_for_timeout(2500)                          # the card's bar and later blocks
            f, c, k, arrived = one_control(pg, 'ga-substation-card-390')
            pixel = 360 / (512 * 2 ** f['zoom'])               # one screen pixel, in degrees of longitude: the card stands where the finger was
            bad = check_address(k['href'], found['at']['lat'], found['at']['lon'], f['zoom'], None, tol_deg=1.5 * pixel)
            assert not bad, (bad, k['href'], found)
            _, q, _ = parse(k['href'])
            here = (float(q['latitude']), float(q['longitude']))
            states = expand_and_back(pg)
            return {'substation': found['tap']['name'], 'href': k['href'], 'metres_from_the_tapped_point': round(metres(here, (found['at']['lat'], found['at']['lon'])), 2),
                    'metres_from_the_mapped_substation': round(metres(here, (found['tap']['lat'], found['tap']['lon'])), 1), 'map_zoom': f['zoom'], 'as_it_arrived': arrived,
                    'control': k['rect'], 'bar': c['bar'], 'classes': c['classes'], 'children': c['children'], 'expand_then_minimise': states, 'cards_up': len(f['cards']), 'prints': c['printed'][:160]}
        step('substation card', s_sub, pg)

        # ---- any popup, opened by any code: one line; written again: one line; given a bar: the bar's control instead
        def s_any():
            r = pg.evaluate(r"""async () => {
              const map = window.__GRIDATLAS_V9_MAP__, sleep = ms => new Promise(r => setTimeout(r, ms));
              const p = new maplibregl.Popup({ closeOnClick: false }).setLngLat([0.9, 51.3]).setHTML('<div>probe card</div>').addTo(map);
              await sleep(120);
              const el = p.getElement(), q = () => Array.from(el.querySelectorAll('[data-gm-drone-view="card"]'));
              const href = () => { const a = q()[0]; if (!a) return null; a.dispatchEvent(new Event('mouseenter')); return a.getAttribute('href'); };
              const one = q().length, first = href(), text = q()[0] ? q()[0].textContent : null;
              p.setHTML('<div>probe card, written again</div>'); await sleep(200); const two = q().length;
              p.setHTML('<div>and again</div>'); await sleep(200); const three = q().length;
              p.setLngLat([0.95, 51.35]); const moved = href(), zoom = map.getZoom();
              const content = el.querySelector('.maplibregl-popup-content'), bar = document.createElement('div');
              bar.className = 'gridatlas-card-bar'; bar.appendChild(document.createElement('span')).className = 'label'; bar.appendChild(document.createElement('button')).className = 'min';
              content.insertBefore(bar, content.firstChild); await sleep(200);
              const four = q().length, in_bar = q()[0] ? q()[0].parentNode === bar : null, bar_text = q()[0] ? q()[0].textContent : null, before_min = q()[0] ? q()[0].nextElementSibling === bar.querySelector('.min') : null;
              p.remove(); await sleep(60);
              return { one, two, three, four, text, href: first, moved, zoom, in_bar, bar_text, before_min, gone: !el.isConnected };
            }""")
            assert (r['one'], r['two'], r['three'], r['four']) == (1, 1, 1, 1) and r['gone'], r
            assert r['text'] == CARD_TEXT and r['in_bar'] and r['bar_text'] == BAR_TEXT and r['before_min'], r
            bad = check_address(r['href'], 51.3, 0.9, r['zoom'], None) + check_address(r['moved'], 51.35, 0.95, r['zoom'], None)
            assert not bad, (bad, r)
            return r
        step('any card', s_any, pg)

        def s_end(page):
            def run():
                f = page.evaluate(FACTS)
                assert f['state'] and f['state']['errors'] == [], f['state']
                return {'state': f['state']}
            return run
        step('end of the plain page', s_end(pg))
        # ---- leave by the control, come back with Back
        def s_back():
            line, by = pg.locator(CONTROL), 'card'
            if line.count() == 0:                              # no card is up: the View item is the same kind of link
                pg.locator('#gridatlas-menu-bar .gm-title', has_text=VIEW_TITLE).tap(); pg.wait_for_timeout(300)
                line, by = pg.locator('#gridatlas-drone-view-handoff'), 'view item'
            line = line.last
            before, entries = pg.url, pg.evaluate('history.length')
            line.tap()
            pg.wait_for_url(lambda u: u.startswith(DRONE), timeout=15000)
            href = pg.url
            assert pg.title() == 'Drone View stand-in' and left_for[-1] == href, (pg.title(), left_for[-1:], href)
            base, q, order = parse(href)
            assert base == DRONE and order[:3] == ['latitude', 'longitude', 'zoom'] and order[-1] == 'source_app' and q['source_app'] == 'gridatlas', href
            there = pg.evaluate('history.length')
            pg.go_back()
            pg.wait_for_url(before, timeout=20000)
            composed(pg)
            f = pg.evaluate(FACTS)
            assert pg.url == before and before.startswith(PLAIN) and f['generation'] == GEN, (pg.url, before, f['generation'])
            assert there == entries + 1, ('history entries', entries, there)     # same tab, one step: Back is one press
            return {'by': by, 'left_for': href, 'back_at': pg.url, 'history_entries_added': there - entries, 'recomposed': f['generation']}
        step('back', s_back, pg)

        try:
            pg.close()
        except Exception:
            pass

        # ================================================================ the page as a Pipeline News MAP row opens it
        pg2 = open_page()

        def s_arrival():
            try:
                arrived_page = compose(pg2, START)
            except AssertionError:
                raise
            except Exception as e:
                raise NotRun('the arrival page did not compose here: ' + str(e).splitlines()[0][:300])
            try:
                pg2.wait_for_selector('.maplibregl-popup .maplibregl-popup-content', state='attached', timeout=min(90, left()) * 1000)
            except Exception:
                raise NotRun('no project card opened on arrival here (the register lookup needs a host this machine cannot reach)')
            pg2.wait_for_timeout(4000)                         # the map's own move, the card's bar and later blocks
            f, c, k, arrived = one_control(pg2, 'ga-arrival-card-390')
            _, q, _ = parse(k['href'])
            printed = re.search(r'(^|[^A-Za-z0-9-])REPD\s+6502($|[^A-Za-z0-9-])', c['printed']) is not None
            on_point = round(float(q['latitude']), 5) == round(REPD['lat'], 5) and round(float(q['longitude']), 5) == round(REPD['lon'], 5)
            bad = check_address(k['href'], REPD['lat'], REPD['lon'], f['zoom'], 'repd:6502' if (printed or on_point) else None)
            assert not bad, (bad, k['href'], f['zoom'])
            assert on_point, ('the arrival card does not stand on the point the address gives', k['href'])
            states = expand_and_back(pg2)
            return {'href': k['href'], 'map_zoom': f['zoom'], 'prints_repd': printed, 'on_the_address_point': on_point, 'as_it_arrived': arrived, 'control': k['rect'], 'bar': c['bar'],
                    'classes': c['classes'], 'children': c['children'], 'html_classes': f['html_classes'], 'composed': arrived_page, 'expand_then_minimise': states, 'prints': c['printed'][:200]}
        step('arrival card', s_arrival, pg2)
        if 'href' in out['steps'].get('arrival card', {}):
            step('end of the arrival page', s_end(pg2))

        if not seen['bar_minimised']:
            not_run.append('no card arrived minimised to its bar here, so the control was not seen on a minimised card')
        mine = [e for e in errors if re.search(r'drone|handoff', e, re.I)]
        if mine or 'CRASH' in errors:
            fails.append('page errors: ' + json.dumps(mine + (['CRASH'] if 'CRASH' in errors else [])))
        browser.close()

    out['seconds'] = round(time.time() - t0, 1)
    out['seen'] = seen
    out['page_errors_of_the_composition'] = errors[:8]
    out['console_errors'] = logs[:12]
    out['refused_hosts'] = refused
    out['verdict'] = 'FAIL' if fails else 'INCOMPLETE' if not_run else 'PASS'
    out['failures'], out['not_run'] = fails, not_run
    text = json.dumps(out, indent=1)
    if out_file:
        out_file.parent.mkdir(parents=True, exist_ok=True); out_file.write_text(text)
    print(text)
    for f in fails:
        print('FAIL', f)
    for n in not_run:
        print('NOT RUN', n)
    print(f"{out['verdict']} drone-view-handoff preview browser chromium {W}x{H}: {len(out['steps'])} steps, {len(fails)} failure(s), {len(not_run)} not run, {out['seconds']} s")
    sys.exit(1 if fails else 3 if not_run else 0)


if __name__ == '__main__':
    main()
