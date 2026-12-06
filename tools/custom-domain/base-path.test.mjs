/**
 * The base-path module resolves every key data URL under both bases:
 *   https://ventusltd.github.io/gridatlas/   (GitHub Pages project path)
 *   https://gridatlas.globalgrid2050.com/    (custom domain root)
 * plus the two local test-server shapes (/gridatlas/ prefix and root).
 * Runs the shipped module bytes in node:vm against a minimal window.
 *
 *   node --test tools/custom-domain/base-path.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, HOME, inventory, compositionFiles } from './inventory.mjs';

const MODULE = path.join(ROOT, 'atlas/modules/202612060240-base-path.js');
const SOURCE = fs.readFileSync(MODULE, 'utf8');

const BASES = [
  { page: 'https://ventusltd.github.io/gridatlas/atlas/', base: 'https://ventusltd.github.io/gridatlas/', rewriting: false },
  { page: 'https://gridatlas.globalgrid2050.com/atlas/', base: 'https://gridatlas.globalgrid2050.com/', rewriting: true },
  { page: 'https://gridatlas.globalgrid2050.com/atlas/v/202612060240/?repd_ref=1#x', base: 'https://gridatlas.globalgrid2050.com/', rewriting: true },
  { page: 'http://127.0.0.1:8873/gridatlas/atlas/v/202612060240/', base: 'http://127.0.0.1:8873/gridatlas/', rewriting: true },
  { page: 'http://127.0.0.1:8873/atlas/v/202612060240/', base: 'http://127.0.0.1:8873/', rewriting: true }
];

/* A fresh window per page, with recording fetch and XMLHttpRequest. */
function load(page) {
  const location = new URL(page);
  const calls = [];
  class FakeXHR {
    open(method, url) { this.method = method; this.url = String(url); this.final = this.url; }
    get responseURL() { return this.final; }
  }
  const win = {
    location: { href: location.href, origin: location.origin, pathname: location.pathname },
    fetch(input, init) { calls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url); return Promise.resolve({ input, init }); },
    XMLHttpRequest: FakeXHR,
    setTimeout,
    URL, Request
  };
  win.window = win;
  vm.runInNewContext(SOURCE, { window: win, URL, Request, Object, String, WeakSet }, { filename: MODULE });
  return { win, calls, FakeXHR };
}

/* Every home-absolute URL a runtime JS file requests, from the inventory. */
/* The base-path module itself names the old prefix (its HOME constant and its
   comments) but requests nothing from it, so it is left out. That matters once
   it is promoted into the live composition. */
const requested = inventory().findings.filter(f => f.kind === 'home-absolute' && f.file !== 'atlas/modules/202612060240-base-path.js');
const keyUrls = [...new Set(requested.map(f => f.value))].sort();
const liveUrls = [...new Set(requested.filter(f => f.compositions.includes('live')).map(f => f.value))].sort();

test('inventory finds the live data URLs that depend on the old base', () => {
  assert.ok(liveUrls.length >= 7, `expected the live REPD, offtakers and data-centre URLs, got ${liveUrls.length}`);
  for (const name of ['repd_projects_202611132345.parquet', 'repd_v9_manifest_202608290716.json', 'offtakers_filtered_202610292000.geojson']) {
    assert.ok(liveUrls.some(u => u.endsWith('/data/' + name)), name);
  }
});

test('every live key data file is published in this repository, so it is served under both bases', () => {
  for (const url of liveUrls) {
    const rest = url.slice(HOME.length);
    assert.ok(fs.existsSync(path.join(ROOT, rest)), `${rest} is not in the repository`);
  }
});

for (const { page, base, rewriting } of BASES) {
  test(`key data URLs resolve under ${page}`, async () => {
    const { win, calls } = load(page);
    const api = win.__GRIDATLAS_BASE__;
    assert.equal(api.base, base);
    assert.equal(api.rewriting, rewriting);
    assert.deepEqual({ ...api.counts }, { fetch: null, xhr: null, sql: null }, 'counts start unknown, never zero');
    for (const url of keyUrls) {
      const expected = base + url.slice(HOME.length);
      assert.equal(api.resolve(url), expected, url);
      await win.fetch(url, { cache: 'no-store' });
      assert.equal(calls.at(-1), expected, 'fetch ' + url);
    }
    // Request objects and URL objects take the same path.
    await win.fetch(new Request(liveUrls[0]));
    assert.equal(calls.at(-1), base + liveUrls[0].slice(HOME.length));
    await win.fetch(new URL(liveUrls[1]));
    assert.equal(calls.at(-1), base + liveUrls[1].slice(HOME.length));
    // Everything else is untouched: other hosts, other repos, relative paths, virtual routes.
    for (const other of [
      'https://ventusltd.github.io/data-gridatlas/202608291237-data-gridatlas/x.parquet',
      'https://raw.githubusercontent.com/Ventusltd/data-grid-gb/x/y.parquet',
      './current.json',
      '../../releases/202608300453-atlas-v9/index.html',
      '/gridatlas/ukpn-secondary-sites.map-ready',
      '/dist/repd_master.json'
    ]) {
      assert.equal(api.resolve(other), other, other);
      await win.fetch(other);
      assert.equal(calls.at(-1), other, 'fetch ' + other);
    }
    assert.equal(api.counts.fetch, rewriting ? keyUrls.length + 2 : null);
  });

  test(`XMLHttpRequest keeps the overlays' redirect check meaningful under ${page}`, () => {
    const { win } = load(page);
    const url = liveUrls.find(u => u.endsWith('.geojson'));
    const expected = base + url.slice(HOME.length);
    const x = new win.XMLHttpRequest();
    x.open('GET', url);
    assert.equal(x.url, expected, 'request goes to the derived base');
    assert.ok(x.responseURL.startsWith(url), 'unredirected response reports the URL asked for');
    const y = new win.XMLHttpRequest();
    y.open('GET', url);
    y.final = 'https://elsewhere.example/moved.geojson';
    assert.equal(y.responseURL, 'https://elsewhere.example/moved.geojson', 'a real redirect is still visible and still refused');
    const z = new win.XMLHttpRequest();
    z.open('GET', 'https://raw.githubusercontent.com/Ventusltd/lightning/main/data/uk_lightning.geojson');
    assert.equal(z.url, 'https://raw.githubusercontent.com/Ventusltd/lightning/main/data/uk_lightning.geojson');
  });

  test(`shared DuckDB SQL reads Parquet from the derived base under ${page}`, async () => {
    const { win } = load(page);
    const seen = [];
    class AsyncDuckDBConnection { query(sql) { seen.push(sql); return sql; } send(sql) { seen.push(sql); return sql; } prepare(sql) { seen.push(sql); return sql; } }
    const duckdb = { AsyncDuckDBConnection };
    let settle;
    win.__GRIDATLAS_DUCKDB_RUNTIME__ = { module_url: 'x', promise: new Promise(r => { settle = r; }) };
    settle({ duckdb, database: {} });
    await new Promise(r => setTimeout(r, 0));
    const parquet = liveUrls.find(u => u.endsWith('.parquet'));
    const c = new AsyncDuckDBConnection();
    c.query(`SELECT * FROM read_parquet('${parquet}') WHERE a=1`);
    assert.equal(seen.at(-1), `SELECT * FROM read_parquet('${base + parquet.slice(HOME.length)}') WHERE a=1`);
    c.query('SELECT 1');
    assert.equal(seen.at(-1), 'SELECT 1');
    assert.equal(win.__GRIDATLAS_DUCKDB_RUNTIME__.module_url, 'x', 'runtime key still reads back');
  });

  test(`sibling /uk_renewables_pipeline/ requests go to globalgrid2050.com under ${page}`, async () => {
    const { win, calls } = load(page);
    await win.fetch('/uk_renewables_pipeline/v9/data/v9.1/build_manifest.json');
    assert.equal(calls.at(-1), rewriting
      ? 'https://globalgrid2050.com/uk_renewables_pipeline/v9/data/v9.1/build_manifest.json'
      : '/uk_renewables_pipeline/v9/data/v9.1/build_manifest.json');
  });
}

test('the loader and shell of the preview resolve relative to the page under both bases', () => {
  const current = JSON.parse(fs.readFileSync(path.join(ROOT, 'atlas/v/202612060240/current.json'), 'utf8'));
  const files = compositionFiles(path.join(ROOT, 'atlas/v/202612060240/current.json'));
  assert.ok(files.includes('atlas/modules/202612060240-base-path.js'));
  for (const page of ['https://ventusltd.github.io/gridatlas/atlas/v/202612060240/', 'https://gridatlas.globalgrid2050.com/atlas/v/202612060240/']) {
    const prefix = new URL(page).pathname.startsWith('/gridatlas/') ? '/gridatlas/' : '/';
    for (const ref of ['./current.json', current.shell.index, current.shell.base, ...current.cartridges.map(c => c.path)]) {
      const resolved = new URL(ref, page);
      assert.ok(resolved.pathname.startsWith(prefix + 'atlas/'), `${ref} at ${page} -> ${resolved.pathname}`);
      if (!ref.endsWith('/')) assert.ok(fs.existsSync(path.join(ROOT, resolved.pathname.slice(prefix.length))), resolved.pathname);
    }
  }
});
