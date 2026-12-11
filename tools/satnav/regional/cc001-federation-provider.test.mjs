// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openCc001Federation } from './cc001-federation-provider.mjs';

const commit = '1'.repeat(40);
const generation = 'a9e6816c7a20';
const crs = 'EPSG:27700';
const prefix = 'data/cc001-road-federation/' + generation;
const base = 'https://raw.githubusercontent.com/Ventusltd/';
const index = base + 'data-federation-map-for-globalgrid2050-all-repos/' + commit + '/generation%3D' + generation + '/';
const repo = 'roads-1';
const payload = base + repo + '/' + commit + '/' + prefix + '/';
const encode = value => Buffer.from(JSON.stringify(value));
const fromBytes = bytes => ({ bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });

function makeFixture(cells, { actual = false, affected = [] } = {}) {
  const bodies = new Map();
  const colBodies = new Map();
  const requests = [];
  for (const cell of cells) {
    const folder = cell.crs === crs ? 'gb' : 'itm';
    const parts = cell.parts.map((bytes, n) => {
      const path = [folder, cell.i, cell.j, 'part-' + String(n).padStart(5, '0') + '.parquet'].join('/');
      const body = Buffer.isBuffer(bytes) ? bytes : encode(bytes);
      bodies.set(payload + path, body);
      return { path, ...fromBytes(body) };
    });
    const path = 'columns/' + cell.crs.slice(5) + '/' + cell.i + '.jsonl';
    const column = colBodies.get(path) ?? { crs: cell.crs, i: cell.i, lines: [] };
    column.lines.push({ crs: cell.crs, i: cell.i, j: cell.j, repository: 'Ventusltd/' + repo, parts });
    colBodies.set(path, column);
  }
  const columns = Array.from(colBodies, ([path, column]) => {
    const body = Buffer.from(column.lines.map(row => JSON.stringify(row)).join('\n') + '\n');
    bodies.set(index + path, body);
    return { crs: column.crs, i: column.i, path, ...fromBytes(body) };
  });
  const manifestBody = encode({
    schema: 'cc001.roads.federation.v1', generation, cell_size_m: 2048, origin_m: [0, 0],
    repositories: Array.from({ length: 10 }, (_, idx) => {
      return { repository: 'Ventusltd/roads-' + (idx + 1), commit, prefix };
    }),
    columns,
    quarantine: { known_affected_cells: affected.length, known_cell_keys: affected }
  });
  const manifest = { url: index + 'manifest.json', ...fromBytes(manifestBody) };
  bodies.set(manifest.url, manifestBody);
  const fixture = {
    manifest, requests, bodies,
    async fetcher(url, { signal, credentials, redirect }) {
      signal?.throwIfAborted();
      assert.equal(credentials, 'omit');
      assert.equal(redirect, 'error');
      requests.push(url);
      return new Response(bodies.get(url) ?? null, { status: bodies.has(url) ? 200 : 404 });
    }
  };
  if (!actual) fixture.decodePart = bytes => JSON.parse(new TextDecoder().decode(bytes));
  return fixture;
}

function nodeRow(id, tile_i, tile_j, source_ordinal) {
  return {
    crs: 0, tile_i, tile_j, record_type: 'nodes', osm_id: id, source_ordinal,
    record_json: JSON.stringify({ id, tags: {}, lat: 51, lon: -1 }),
    geometric: true, primary_owner: source_ordinal === 0
  };
}

test('plans exact VEDIC cells from only intersecting columns and reads a complete multipart cell', async () => {
  const left = nodeRow('9007199254740993', 4, 8, 0);
  const next = nodeRow('9007199254740996', 4, 8, 1);
  const fixture = makeFixture([
    { crs, i: 4, j: 8, parts: [[left], [next]] },
    { crs, i: 4, j: 9, parts: [[nodeRow('1', 4, 9, 0)]] },
    { crs, i: 100, j: 8, parts: [[nodeRow('2', 100, 8, 0)]] }
  ], { affected: [{ crs, i: 4, j: 8 }] });
  const provider = await openCc001Federation(fixture);
  const plan = await provider.planWindow({ crs, center: [8192, 17408], width: 10 });
  assert.deepEqual(plan.cells.map(({ i, j }) => [i, j]), [[4, 8]]);
  assert.deepEqual(plan.affectedCells, [{ crs, i: 4, j: 8 }]);
  assert(provider.isQuarantinedCell(crs, 4, 8));
  assert(!provider.isQuarantinedCell('EPSG:2157', 4, 8));
  assert.deepEqual(plan.missingCells.map(({ i, j }) => [i, j]), [[3, 8]]);
  assert.deepEqual(fixture.requests, [fixture.manifest.url, index + 'columns/27700/4.jsonl']);
  const cells = [];
  for await (const cell of provider.readCells(plan)) cells.push(cell);
  assert.equal(cells.length, 1);
  assert.deepEqual(cells[0].records, [left, next]);
  assert.deepEqual(fixture.requests.slice(2), [0, 1].map(n => payload + 'gb/4/8/part-0000' + n + '.parquet'));
  await assert.rejects(provider.readCells(plan, { order: () => [] }).next(), /preserve exact selection/);
});

test('rejects a corrupt last part before yielding anything from the cell', async () => {
  const row = nodeRow('11', 8, 9, 0);
  const fixture = makeFixture([{ crs, i: 8, j: 9, parts: [[row], [nodeRow('12', 8, 9, 1)]] }]);
  const altered = Buffer.from(fixture.bodies.get(payload + 'gb/8/9/part-00001.parquet'));
  altered[10] ^= 1;
  fixture.bodies.set(payload + 'gb/8/9/part-00001.parquet', altered);
  const provider = await openCc001Federation(fixture);
  const plan = await provider.planWindow({ crs, center: [17408, 19456], width: 100 });
  await assert.rejects(provider.readCells(plan).next(), /digest mismatch/);
  assert.equal(provider.cacheSnapshot().cells.entries, 0);
});

test('moving prefetch reuses verified cells and the foreground route cache', async () => {
  const fixture = makeFixture(Array.from({ length: 8 }, (_, i) => ({
    crs, i, j: 8, parts: [[nodeRow(String(i + 1), i, 8, 0)]]
  })), { affected: [{ crs, i: 0, j: 8 }] });
  const provider = await openCc001Federation(fixture);
  const center = [2.5 * 2048, 8.5 * 2048];
  const first = await provider.prefetchWindow({ crs, center });
  assert.equal(first.status, 'complete');
  assert.equal(first.plannedCells, 5);
  assert.equal(first.warmedCells, 4);
  assert(!fixture.requests.some(url => url.includes('/gb/0/8/')));

  const shifted = [center[0] + 2048, center[1]];
  const start = fixture.requests.length;
  const second = await provider.prefetchWindow({ crs, center: shifted });
  assert.equal(second.warmedCells, 1);
  assert.deepEqual(fixture.requests.slice(start), [
    index + 'columns/27700/5.jsonl', payload + 'gb/5/8/part-00000.parquet'
  ]);

  const routePlan = await provider.planWindow({ crs, center, width: 100 });
  const cells = [];
  for await (const cell of provider.readCells(routePlan)) cells.push(cell);
  assert.equal(cells[0].records[0].osm_id, '3');
  assert(Object.isFrozen(cells[0].records[0]));
  assert.equal(fixture.requests.length, start + 2);
  assert.equal(provider.cacheSnapshot().cells.entries, 5);
});

test('a foreground route cancels speculative acquisition before a cell is cached', async () => {
  const fixture = makeFixture([{ crs, i: 8, j: 9, parts: [[nodeRow('11', 8, 9, 0)], [nodeRow('12', 8, 9, 1)]] }]);
  let active = 0;
  let peak = 0;
  let started;
  const firstTransfer = new Promise(resolve => { started = resolve; });
  const frozenPart = payload + 'gb/8/9/part-00001.parquet';
  let block = true;
  const provider = await openCc001Federation({
    ...fixture,
    async fetcher(url, options) {
      active++;
      peak = Math.max(peak, active);
      try {
        if (url === frozenPart && block) {
          block = false;
          started();
          await new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
        }
        return await fixture.fetcher(url, options);
      } finally {
        active--;
      }
    }
  });
  const options = { crs, center: [17408, 19456], width: 100 };
  const speculative = provider.prefetchWindow(options);
  await firstTransfer;
  const routePlan = await provider.planWindow(options);
  assert.equal((await speculative).status, 'cancelled');
  assert.equal(provider.cacheSnapshot().cells.entries, 0);
  const cells = [];
  for await (const cell of provider.readCells(routePlan)) cells.push(cell);
  assert.deepEqual(cells[0].records.map(row => row.osm_id), ['11', '12']);
  assert.equal(provider.cacheSnapshot().cells.entries, 1);
  assert.equal(peak, 2);
  assert.equal(provider.cacheSnapshot().peakActiveReads, 2);
});

test('resident decoded cells stay within the cache entry limit after moving the window', async () => {
  const fixture = makeFixture(Array.from({ length: 68 }, (_, j) => ({
    crs, i: 8, j, parts: [[nodeRow(String(j + 1), 8, j, 0)]]
  })));
  const provider = await openCc001Federation(fixture);
  async function readCell(j) {
    for await (const cell of provider.openWindow({ crs, center: [17408, (j + 0.5) * 2048], width: 100 })) {
      assert.equal(cell.j, j);
    }
  }
  for (let j = 0; j < 68; j++) await readCell(j);
  assert.equal(provider.cacheSnapshot().cells.entries, 64);
  assert.equal(provider.cacheSnapshot().cells.evictions, 4);
  assert.equal(fixture.requests.length, 70);
  await readCell(67);
  assert.equal(fixture.requests.length, 70);
  await readCell(0);
  assert.equal(fixture.requests.length, 71);
  assert.equal(provider.cacheSnapshot().cells.evictions, 5);
});

test('stale window and non-immutable manifest fail before a request', async () => {
  const fixture = makeFixture([{ crs, i: 8, j: 9, parts: [[nodeRow('11', 8, 9, 0)]] }]);
  await assert.rejects(openCc001Federation({
    ...fixture, manifest: { ...fixture.manifest, url: fixture.manifest.url.replace(commit, 'main') }
  }), /must pin a Git commit/);
  assert.equal(fixture.requests.length, 0);
  const provider = await openCc001Federation(fixture);
  const controller = new AbortController();
  const plan = await provider.planWindow({ crs, center: [17408, 19456], width: 100 });
  controller.abort();
  await assert.rejects(provider.readCells(plan, { signal: controller.signal }).next(), { name: 'AbortError' });
  assert.equal(fixture.requests.length, 2);
});

const resultDir = process.env.CC001_LOCAL_RESULT;
test('reads exact producer Parquets for both national CRSs, including multipart ordinals', {
  skip: resultDir ? false : 'set CC001_LOCAL_RESULT to the verified local producer result directory'
}, async () => {
  const cases = [
    { crs, folder: 'gb', i: 4, j: 438, parts: 1, firstId: '1450096812', rows: 32 },
    { crs: 'EPSG:2157', folder: 'itm', i: 357, j: 427, parts: 2, firstId: '18402538' }
  ];
  const cells = await Promise.all(cases.map(async cell => ({
    ...cell,
    parts: await Promise.all(Array.from({ length: cell.parts }, (_, n) => readFile(
      [resultDir, cell.folder, cell.i, cell.j, 'part-0000' + n + '.parquet'].join('/')
    )))
  })));
  const provider = await openCc001Federation(makeFixture(cells, { actual: true }));
  for (const { crs, i, j, rows, firstId } of cases) {
    const plan = await provider.planWindow({ crs, center: [(i + 0.5) * 2048, (j + 0.5) * 2048], width: 20 });
    const { value, done } = await provider.readCells(plan).next();
    assert.equal(done, false);
    assert.equal(value.records[0].osm_id, firstId);
    assert.equal(typeof value.records[0].source_ordinal, 'bigint');
    assert.equal(JSON.parse(value.records[0].record_json).id, firstId);
    assert(value.records.some(row => row.record_type === 'ways'));
    if (rows !== undefined) assert.equal(value.records.length, rows);
  }
});
