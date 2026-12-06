"""Browser proof for the base-path preview at 390x844 (iPhone-class, touch).

Serves this checkout at BOTH addresses through Playwright routing, so no server
or DNS is needed:
  home    https://ventusltd.github.io/gridatlas/...   (repo served under /gridatlas/)
  domain  https://gridatlas.globalgrid2050.com/...    (repo served at the root;
          https://ventusltd.github.io/gridatlas/* answers 301 to the domain with
          access-control-allow-origin: *, as GitHub Pages does once the custom
          domain is set)

For each address it composes the preview atlas/v/202612060240/ and checks, in
the page, through the overlays' own code:
  - the derived base;
  - Lightning REPD rows: window.__GRIDATLAS_MODULES__.repdRecords.records() for
    Cleve Hill (the lightning overlay's pinned manifest fetch, which refuses
    redirects, then DuckDB read_parquet of its pinned Parquet), and the row
    text it renders ("Record . REPD 6502 ...", not "REPD record unavailable");
  - Offtakers: ukOfftakers.setOn(true) loads its pinned GeoJSON through
    XMLHttpRequest with its own redirect check and SHA-256 pin;
  - the same-origin /uk_renewables_pipeline/ deep link ends at globalgrid2050.com.
At the domain it also loads V9.197 without the module (its pinned copy
atlas/v/202611222343/, which is the live composition until the promotion is
merged) as a control and requires that the REPD row and the offtakers both FAIL
there (the defect the preview
removes; Safari words this failure "Load failed"). Playwright does not route
the follow-up of a 301 it fulfilled, so in the control the redirected request
leaves the harness (it fails at the proxy in a sandbox; in CI it reaches the
live domain, read only). Either way the live overlays refuse it, which is the
failure being reproduced. In WebKit that follow-up never settled in CI, so
there the old address fails at the network level instead (what Safari reports
as "Load failed").

When atlas/current.json already composes base-path (the promotion branch), the
live atlas/ is checked at both addresses as well, with the same checks.

Exit 0 pass, 1 fail, 3 when a check could not run here (for example DuckDB's
Parquet extension host is unreachable); 3 is never a pass.

  python3 tools/custom-domain/base-path-browser.py [chromium|webkit]

GRIDATLAS_VENDOR_DIR (optional, local sandboxes without CDN access): a folder
holding maplibre-gl.js/.css (npm maplibre-gl@3.6.2 dist), duckdb-esm.mjs (an
ESM bundle of @duckdb/duckdb-wasm@1.29.0) and the duckdb dist worker/wasm files.
CI leaves it unset and uses the real CDN.
"""
import hashlib, json, mimetypes, os, pathlib, subprocess, sys, time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
GEN = '202612060240'
CONTROL_GEN = '202611222343'  # V9.197, the composition the module is added to
HOME = 'https://ventusltd.github.io/gridatlas/'
DOMAIN = 'https://gridatlas.globalgrid2050.com/'
VENDOR = os.environ.get('GRIDATLAS_VENDOR_DIR')
MANIFEST = HOME + 'data/repd_v9_manifest_202608290716.json'
MANIFEST_SHA = '8850567ff9f1d2b6996b4e0d9707320030f3466a0b821cdcfc5325322b8be8c8'
GEOJSON = HOME + 'data/offtakers_filtered_202610292000.geojson'
PARQUET = HOME + 'data/repd_projects_202611132345.parquet'
CORS = {'access-control-allow-origin': '*'}
PARQUET_REQUESTS = []
NOT_RUN = []
EXT_BLOCKED = 'extensions.duckdb.org'
# Sandbox mode without a vendored Parquet extension: DuckDB cannot read Parquet at
# all (it fails or waits out the overlay's 15 s limit), so a REPD row error there
# is "not run", never a pass. CI (no vendor folder) must pass outright.
NO_LOCAL_EXT = bool(VENDOR) and not any(pathlib.Path(VENDOR).glob('*parquet.duckdb_extension.wasm'))
SIBLING_REQUESTS = []
SIBLING = 'https://globalgrid2050.com/uk_renewables_pipeline/'
OLD_SIBLING = 'https://ventusltd.github.io/uk_renewables_pipeline/'
DEEP = '/uk_renewables_pipeline/v9/data/v9.1/build_manifest.json'
REPD_POINT = [0.913885, 51.338767]  # Cleve Hill: REPD 6502 (solar) and 7856 (battery) in the pinned Parquet
REPD_ROW = {'name': 'Cleve Hill Solar Project', 'capacity': 373, 'raw_tech': 'Solar Photovoltaics', 'status': 'operational'}


def serve_repo(route, rel):
    rel = rel.split('?')[0].split('#')[0].lstrip('/')
    path = ROOT / rel
    if rel == '' or rel.endswith('/') or path.is_dir():
        path = path / 'index.html'
    try:
        path.resolve().relative_to(ROOT)
    except ValueError:
        return route.fulfill(status=403, body='outside')
    if not path.is_file():
        return route.fulfill(status=404, body='not found', headers=CORS)
    body = path.read_bytes()
    ctype = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
    if path.suffix in ('.js', '.mjs'):
        ctype = 'text/javascript'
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


def router(mode, engine='chromium'):
    def handle(route):
        url = route.request.url
        parts = urlsplit(url)
        if parts.path.endswith('.parquet'):
            PARQUET_REQUESTS.append(url)
        if url.startswith(SIBLING):
            SIBLING_REQUESTS.append(url)
            return route.fulfill(status=200, json={'stub': 'sibling site, not served by this test'}, headers=CORS)
        if url.startswith(OLD_SIBLING):
            # The old address leaves this path alone; GitHub Pages then redirects the
            # user site to globalgrid2050.com. That redirect is GitHub's, not this
            # module's, so the test answers here and only checks the URL asked for.
            SIBLING_REQUESTS.append(url)
            return route.fulfill(status=200, json={'stub': 'old address, GitHub Pages redirects it to globalgrid2050.com'}, headers=CORS)
        if url.startswith(DOMAIN):
            return serve_repo(route, parts.path)
        if url.startswith(HOME):
            rest = url[len(HOME):]
            if mode == 'domain':
                if engine == 'webkit':
                    # WebKit sends the follow-up of a fulfilled 301 past the harness to
                    # the real host, and in CI that page never settled (300 s). The
                    # request fails here instead: Safari's "Load failed" is the same
                    # network-level failure. Chromium keeps the real 301.
                    return route.abort('failed')
                return route.fulfill(status=301, headers={**CORS, 'location': DOMAIN + rest})
            return serve_repo(route, rest)
        if VENDOR and parts.netloc == 'cdn.jsdelivr.net' and ('maplibre-gl@3.6.2' in url or '@duckdb/duckdb-wasm@1.29.0' in url):
            return vendor(route, url)
        if VENDOR and parts.netloc == 'extensions.duckdb.org':
            # Sandbox mode: serve a vendored extension (named as its URL path with
            # '/' replaced by '_', e.g. v1.1.1_wasm_eh_parquet.duckdb_extension.wasm)
            # or fail at once, so the result is "not run", not a slow timeout.
            f = pathlib.Path(VENDOR) / parts.path.strip('/').replace('/', '_')
            if f.is_file():
                return route.fulfill(status=200, body=f.read_bytes(), headers={**CORS, 'content-type': 'application/wasm'})
            return route.abort()
        if VENDOR and parts.netloc == 'basemaps.cartocdn.com':
            if url.endswith('style.json'):
                return route.fulfill(json={'version': 8, 'name': 'local-empty', 'sources': {}, 'layers': []}, headers=CORS)
            return route.abort()
        return route.continue_()
    return handle


PROBE = """async ({manifest, geojson, sha}) => {
  const out = {};
  const b = window.__GRIDATLAS_BASE__ || null;
  out.base = b && b.base; out.rewriting = b && b.rewriting;
  // Every wait is bounded: WebKit can leave a request that follows a 301 the
  // harness fulfilled unsettled for good (seen in CI on the control page).
  const ac = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
  try {
    const r = await fetch(manifest, {cache: 'no-store', signal: ac(30000)});
    const buf = await r.arrayBuffer();
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join('');
    out.fetch = {ok: r.ok, redirected: r.redirected, sha_ok: h === sha};
  } catch (e) { out.fetch = {error: String(e && e.message || e)}; }
  out.xhr = await new Promise(res => {
    const x = new XMLHttpRequest();
    x.open('GET', geojson);
    x.timeout = 30000;
    x.ontimeout = () => res({error: 'timeout'});
    x.onload = () => res({status: x.status, redirect_check_passes: !x.responseURL || x.responseURL.startsWith(geojson)});
    x.onerror = () => res({error: 'network error'});
    x.send();
  });
  try {
    const r = await fetch(DEEP_LINK_PLACEHOLDER, {cache: 'no-store', signal: ac(30000)});
    out.deep_link = {status: r.status, final_url: r.url};
  } catch (e) { out.deep_link = {error: String(e && e.message || e)}; }
  return out;
}"""

# The overlays' own code paths, as a tester reaches them: the lightning
# overlay's REPD record reader (what fills a REPD row) and the offtakers layer.
MODULES = """async ({point, row}) => {
  const out = {};
  const NS = () => window.__GRIDATLAS_MODULES__ || {};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const wait = async (f, ms) => { const t0 = performance.now(); while (performance.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(250); } return null; };
  const cap = (p, ms, what) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(what + ' timeout')), ms))]);
  const rr = await wait(() => NS().repdRecords, 30000);
  if (!rr) out.repd = {error: 'repdRecords not installed'};
  else {
    await wait(() => window.__GRIDATLAS_DUCKDB_RUNTIME__, 30000);
    try {
      const C = await cap(rr.records([point]), 120000, 'REPD record');
      const rows = C.get(String(point)) || [];
      const block = rr.block(row, point, C, null);
      out.repd = {source: rr.source, refs: rows.map(r => String(r.repd_ref)).sort(), text: block.textContent};
    } catch (e) {
      const block = rr.block(row, point, new Map(), e);
      out.repd = {source: rr.source, error: String(e && e.message || e), text: block.textContent};
    }
  }
  const off = await wait(() => NS().ukOfftakers, 30000);
  if (!off) out.offtakers = {error: 'ukOfftakers not installed'};
  else {
    off.setOn(true);
    await wait(() => off.state.data || off.state.err, 90000);
    const d = off.state.data;
    out.offtakers = {dots: d && d.dots ? d.dots.length : null, error: off.state.err || (d ? null : 'timeout')};
  }
  const b = window.__GRIDATLAS_BASE__;
  out.counts = b ? {...b.counts} : null;
  return out;
}"""


def run(engine, mode, page_url, expect_base, control=False):
    with sync_playwright() as p:
        browser = getattr(p, engine).launch()
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=engine == 'chromium', has_touch=True)
        ctx.route('**/*', router(mode, engine))
        page = ctx.new_page()
        errors, crashed = [], []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('crash', lambda *_: crashed.append(True))
        del PARQUET_REQUESTS[:], SIBLING_REQUESTS[:]
        out = {'engine': engine, 'mode': mode, 'page': page_url, 'expect_base': expect_base, 'control': control}
        try:
            page.goto(page_url, wait_until='domcontentloaded', timeout=60000)
            page.wait_for_function("document.documentElement.dataset.gridatlasGeneration || document.body?.dataset.gridatlasRouter === 'failed'", timeout=60000)
            out['composed'] = page.evaluate("({gen: document.documentElement.dataset.gridatlasGeneration || null, failed: document.body?.dataset.gridatlasRouter === 'failed', loaded: (window.__GRIDATLAS_ATLAS__?.loaded_cartridges || []).length})")
            page.wait_for_timeout(1500)
            out['probe'] = page.evaluate(PROBE.replace('DEEP_LINK_PLACEHOLDER', json.dumps(DEEP)), {'manifest': MANIFEST, 'geojson': GEOJSON, 'sha': MANIFEST_SHA})
            out['modules'] = page.evaluate(MODULES, {'point': REPD_POINT, 'row': REPD_ROW})
        except Exception as e:
            out['error'] = str(e).splitlines()[0]
        out['crashed'] = bool(crashed)
        out['parquet_requests'] = sorted(set(PARQUET_REQUESTS))
        out['sibling_requests'] = sorted(set(SIBLING_REQUESTS))
        out['page_errors'] = errors[:5]
        browser.close()
        return out


def check(r, base, mode, tag, gen=GEN):
    f = []
    if 'error' in r or r.get('crashed'):
        return [f"{tag}: page did not finish: {r.get('error')} crashed={r['crashed']}"]
    c, pr, m = r['composed'], r['probe'], r['modules']
    if c['failed'] or c['gen'] != gen or c['loaded'] != 10:
        f.append(f'{tag}: composition {c}')
    if pr['base'] != base:
        f.append(f"{tag}: base {pr['base']} != {base}")
    if pr['fetch'] != {'ok': True, 'redirected': False, 'sha_ok': True}:
        f.append(f"{tag}: fetch {pr['fetch']}")
    if pr['xhr'] != {'status': 200, 'redirect_check_passes': True}:
        f.append(f"{tag}: xhr {pr['xhr']}")
    deep_want = SIBLING if mode == 'domain' else OLD_SIBLING
    if pr['deep_link'].get('status') != 200 or not str(pr['deep_link'].get('final_url', '')).startswith(deep_want):
        f.append(f"{tag}: deep link {pr['deep_link']}")
    rp = m['repd']
    want = base + 'data/repd_projects_202608290716.parquet'
    if EXT_BLOCKED in str(rp.get('error', '')) or (NO_LOCAL_EXT and rp.get('error')):
        # DuckDB-WASM loads its Parquet extension from extensions.duckdb.org before
        # it reads any file. Where that host is unreachable (this sandbox) the REPD
        # row cannot be proved here: recorded as not run, never as a pass.
        sql = (m.get('counts') or {}).get('sql')
        NOT_RUN.append(f'{tag}: lightning REPD row DuckDB step not run here ({EXT_BLOCKED} unreachable); '
                       f'manifest fetch passed the overlay redirect check; SQL rewrites seen: {sql}')
        if mode == 'domain' and not sql and not NO_LOCAL_EXT:
            f.append(f'{tag}: the REPD SQL was not rewritten to the derived base: {m.get("counts")}')
    else:
        if rp.get('refs') != ['6502', '7856'] or 'REPD 6502' not in rp.get('text', ''):
            f.append(f'{tag}: lightning REPD row {rp}')
        if want not in r['parquet_requests'] or (mode == 'domain' and any(u.startswith(HOME) for u in r['parquet_requests'])):
            f.append(f"{tag}: DuckDB did not read {want}: {r['parquet_requests']}")
    off = m['offtakers']
    if off.get('error') or not off.get('dots'):
        f.append(f'{tag}: offtakers {off}')
    return f


CASE_TIMEOUT = 300  # seconds per page, hard: a hung browser cannot hold the run


def run_isolated(engine, mode, url, base, control=False):
    """One page in its own process, so a hung engine is killed, not waited on."""
    args = [sys.executable, __file__, '--case', json.dumps([engine, mode, url, base, control])]
    t0 = time.time()
    try:
        p = subprocess.run(args, capture_output=True, text=True, timeout=CASE_TIMEOUT)
        r = json.loads(p.stdout.strip().splitlines()[-1]) if p.returncode == 0 else {
            'engine': engine, 'mode': mode, 'page': url, 'control': control, 'crashed': False,
            'error': f'case process exit {p.returncode}: {p.stderr.strip()[-300:]}'}
    except subprocess.TimeoutExpired:
        r = {'engine': engine, 'mode': mode, 'page': url, 'control': control, 'crashed': False,
             'error': f'page did not finish within {CASE_TIMEOUT} s (process killed)'}
    print(f'{engine} {mode} {urlsplit(url).path}: {time.time() - t0:.0f} s', file=sys.stderr, flush=True)
    return r


def main():
    if len(sys.argv) > 2 and sys.argv[1] == '--case':
        engine, mode, url, base, control = json.loads(sys.argv[2])
        print(json.dumps(run(engine, mode, url, base, control=control)))
        return
    engine = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
    results, failures = [], []
    cases = [
        ('home', HOME + f'atlas/v/{GEN}/', HOME),
        ('domain', DOMAIN + f'atlas/v/{GEN}/', DOMAIN),
    ]
    live = json.loads((ROOT / 'atlas/current.json').read_text())
    if 'base-path' in live['cartridge_order']:
        cases += [('home', HOME + 'atlas/', HOME, live['generation']), ('domain', DOMAIN + 'atlas/', DOMAIN, live['generation'])]
    for mode, url, base, *gen in cases:
        r = run_isolated(engine, mode, url, base)
        results.append(r)
        failures += check(r, base, mode, f'{engine} {mode} {urlsplit(url).path}', *gen)
    control = run_isolated(engine, 'domain', DOMAIN + f'atlas/v/{CONTROL_GEN}/', DOMAIN, control=True)
    control['note'] = 'V9.197 without the module at the domain: the REPD row and the offtakers are expected to fail'
    if (control.get('composed') or {}).get('gen') != CONTROL_GEN:
        failures.append(f"control did not compose V9.197: {control.get('composed')}")
    results.append(control)
    m = control.get('modules') or {}
    rp, off = m.get('repd') or {}, m.get('offtakers') or {}
    if 'error' in control or control.get('crashed'):
        failures.append(f"control did not finish: {control.get('error')}")
    else:
        if not rp.get('error') or 'unavailable' not in rp.get('text', ''):
            failures.append(f'control did not reproduce the REPD row failure: {rp}')
        if not off.get('error'):
            failures.append(f'control did not reproduce the offtakers failure: {off}')
    print(json.dumps(results, indent=1))
    for f in failures:
        print('FAIL', f)
    for n in NOT_RUN:
        print('NOT RUN', n)
    verdict = 'FAIL' if failures else 'INCOMPLETE' if NOT_RUN else 'PASS'
    print(f'{verdict} base-path browser {engine} 390x844: {len(cases)} pages + 1 control, {len(failures)} failure(s), {len(NOT_RUN)} check(s) not run')
    # 0 pass; 1 fail; 3 could not run every check from here (never a pass)
    sys.exit(1 if failures else 3 if NOT_RUN else 0)


if __name__ == '__main__':
    main()
