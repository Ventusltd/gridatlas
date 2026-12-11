// SPDX-License-Identifier: Apache-2.0
import { regionalWindow } from '../../vedic/regional-core.mjs';
import { readVerifiedShard } from '../../vedic/regional-io.mjs';
import { decodeCc001Parquet } from './cc001-parquet.mjs';

const RAW = 'https://raw.githubusercontent.com/';
const CRS = new Map([['EPSG:27700', { code: 0, folder: 'gb' }], ['EPSG:2157', { code: 1, folder: 'itm' }]]);
const utf8 = new TextDecoder('utf-8', { fatal: true });
const PITCH = 2048;
const MAX_WINDOW_METRES = 30_000;
const MAX_CELL_COUNT = 256;
const MAX_PART_BYTES = 5_000_000;
const MAX_COLUMN_BYTES = 2_000_000;
const MAX_MANIFEST_BYTES = 2_000_000;
const MAX_CELL_BYTES = 5_000_000;
const MAX_CELL_ROWS = 100_000;
const MAX_WINDOW_BYTES = 90_000_000;
const CONCURRENT_SHARDS = 2;
const PREFETCH_WIDTH = 10_000;
const PREFETCH_BYTES = 4 * 1024 * 1024;
const CACHE_CELL_BYTES = 40 * 1024 * 1024;
const CACHE_CELL_ROWS = 150_000;
const CACHE_CELLS = 64;
const CACHE_COLUMN_BYTES = 8 * 1024 * 1024;
const CACHE_COLUMNS = 16;

function need(condition, reason) {
  if (!condition) throw new Error('CC-001 ' + reason);
}

function storedEntry(entry, url, maxBytes) {
  need(Number.isSafeInteger(entry?.bytes) && entry.bytes > 0 && entry.bytes <= maxBytes
    && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.sha256), 'invalid shard identity');
  return Object.freeze({ url, bytes: entry.bytes, sha256: entry.sha256 });
}

function exactManifestUrl(value) {
  const url = new URL(value);
  const unescapedEquals = value.replace(/%3d/gi, '=');
  need(url.href === value && /^https:\/\/raw\.githubusercontent\.com\/[\w.-]+\/[\w.-]+\/[a-f0-9]{40}\/[\w.=/\-]+\/manifest\.json$/.test(unescapedEquals),
    'manifest URL must pin a Git commit');
  return url;
}

function cellKey(i, j) {
  return i + '/' + j;
}

function createCache(maxEntries, maxBytes, maxRows = Infinity) {
  const entries = new Map();
  let bytes = 0;
  let rows = 0;
  let hits = 0;
  let evictions = 0;
  function get(key) {
    const entry = entries.get(key);
    if (!entry) return;
    hits++;
    entries.delete(key);
    entries.set(key, entry);
    return entry.value;
  }
  function set(key, value, entryBytes, entryRows = 0) {
    if (entries.has(key) || entryBytes > maxBytes || entryRows > maxRows) return;
    while (entries.size >= maxEntries || bytes + entryBytes > maxBytes || rows + entryRows > maxRows) {
      const oldest = entries.keys().next().value;
      const entry = entries.get(oldest);
      entries.delete(oldest);
      bytes -= entry.bytes;
      rows -= entry.rows;
      evictions++;
    }
    entries.set(key, { value, bytes: entryBytes, rows: entryRows });
    bytes += entryBytes;
    rows += entryRows;
  }
  return { get, set, snapshot: () => ({ entries: entries.size, estimatedBytes: bytes, rows, hits, evictions }) };
}

function parseManifest(manifest, url) {
  need(manifest?.schema === 'cc001.roads.federation.v1' && /^[a-f0-9]{12}$/.test(manifest.generation)
    && manifest.cell_size_m === PITCH && Array.isArray(manifest.origin_m) && manifest.origin_m.length === 2
    && manifest.origin_m.every(value => value === 0), 'invalid generation or lattice');
  need(url.pathname.replace(/%3d/gi, '=').endsWith('/generation=' + manifest.generation + '/manifest.json'), 'generation path mismatch');
  need(Array.isArray(manifest.repositories) && manifest.repositories.length === 10, 'invalid federation repositories');
  const repositories = new Map();
  const prefix = 'data/cc001-road-federation/' + manifest.generation;
  for (const repo of manifest.repositories) {
    need(/^Ventusltd\/[\w.-]+$/.test(repo?.repository) && /^[a-f0-9]{40}$/.test(repo.commit)
      && repo.prefix === prefix && !repositories.has(repo.repository.toLowerCase()), 'invalid or duplicate repository');
    repositories.set(repo.repository.toLowerCase(), RAW + repo.repository + '/' + repo.commit + '/' + prefix + '/');
  }
  need(Array.isArray(manifest.columns) && manifest.columns.length > 0 && manifest.columns.length <= 2048,
    'invalid federation column count');
  const columns = new Map();
  for (const column of manifest.columns) {
    need(CRS.has(column?.crs) && Number.isSafeInteger(column.i)
      && column.path === 'columns/' + column.crs.slice(5) + '/' + column.i + '.jsonl', 'invalid column identity');
    const key = column.crs + '/' + column.i;
    need(!columns.has(key), 'duplicate column');
    columns.set(key, storedEntry(column, new URL(column.path, url).href, MAX_COLUMN_BYTES));
  }
  const knownCells = manifest.quarantine?.known_cell_keys;
  need(Array.isArray(knownCells) && knownCells.length === manifest.quarantine.known_affected_cells,
    'invalid quarantine inventory');
  const quarantine = new Set();
  for (const cell of knownCells) {
    need(CRS.has(cell?.crs) && Number.isSafeInteger(cell.i) && Number.isSafeInteger(cell.j), 'invalid quarantine cell');
    const key = cell.crs + '/' + cellKey(cell.i, cell.j);
    need(!quarantine.has(key), 'duplicate quarantine cell');
    quarantine.add(key);
  }
  return { repositories, columns, quarantine };
}

function parseColumn(bytes, col, repositories) {
  const rows = new Map();
  const { crs, i } = col;
  const folder = CRS.get(crs).folder;
  const lines = utf8.decode(bytes).split('\n');
  if (lines.at(-1) === '') lines.pop();
  for (const line of lines) {
    const row = JSON.parse(line);
    need(row?.crs === crs && row.i === i && Number.isSafeInteger(row.j) && !rows.has(row.j), 'wrong or duplicate cell in column');
    const base = typeof row.repository === 'string' && repositories.get(row.repository.toLowerCase());
    need(base && Array.isArray(row.parts) && row.parts.length, 'missing repository or cell parts');
    const parts = row.parts.map((part, seq) => {
      const path = folder + '/' + i + '/' + row.j + '/part-' + String(seq).padStart(5, '0') + '.parquet';
      need(part?.path === path, 'cell part sequence or path mismatch');
      return storedEntry(part, base + path, MAX_PART_BYTES);
    });
    const cellBytes = parts.reduce((sum, part) => sum + part.bytes, 0);
    need(cellBytes <= MAX_CELL_BYTES, 'cell byte budget exceeded');
    rows.set(row.j, Object.freeze({
      crs, i, j: row.j, repository: row.repository, bytes: cellBytes, parts: Object.freeze(parts)
    }));
  }
  return rows;
}

async function readBatches(items, read, signal) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const activeSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const results = [];
  try {
    for (let i = 0; i < items.length; i += CONCURRENT_SHARDS) {
      const batch = items.slice(i, i + CONCURRENT_SHARDS);
      const settled = await Promise.allSettled(batch.map(async item => {
        try {
          return await read(item, activeSignal);
        } catch (error) {
          controller.abort(error);
          throw error;
        }
      }));
      if (controller.signal.aborted) throw controller.signal.reason;
      activeSignal.throwIfAborted();
      results.push(...settled.map(item => item.value));
    }
    return results;
  } finally {
    controller.abort();
  }
}

function validateRecords(records, cell) {
  need(records.length > 0 && records.length <= MAX_CELL_ROWS, 'cell row budget or empty cell');
  const ordinal = new Map([['nodes', 0], ['ways', 0], ['relations', 0]]);
  const ids = new Set();
  let estimatedBytes = 0;
  for (const row of records) {
    const kind = row?.record_type;
    const key = kind + '/' + row?.osm_id;
    const expected = ordinal.get(kind);
    need(row?.crs === CRS.get(cell.crs).code && row.tile_i === cell.i && row.tile_j === cell.j
      && expected !== undefined && (row.source_ordinal === expected || row.source_ordinal === BigInt(expected))
      && typeof row.osm_id === 'string' && /^\d+$/.test(row.osm_id) && typeof row.record_json === 'string'
      && typeof row.geometric === 'boolean' && typeof row.primary_owner === 'boolean'
      && !ids.has(key), 'cell record identity, ownership or ordinal mismatch');
    ids.add(key);
    ordinal.set(kind, expected + 1);
    // Count UTF-16 storage and allowance for each object, scalar and array reference.
    estimatedBytes += 2 * (row.osm_id.length + row.record_json.length) + 256;
    Object.freeze(row);
  }
  return estimatedBytes;
}

/**
 * Open one immutable national generation. A window plan records every absent index cell.
 * Read cells as an async iterator to avoid retaining an entire window of raw Parquet.
 */
export async function openCc001Federation({
  manifest: manifestEntry, fetcher = globalThis.fetch, subtle = globalThis.crypto?.subtle,
  signal, decodePart = decodeCc001Parquet
} = {}) {
  const url = exactManifestUrl(manifestEntry?.url);
  const fetchShard = (entry, activeSignal) => readVerifiedShard(entry, {
    signal: activeSignal, subtle,
    fetcher: (address, options) => fetcher(address, { ...options, referrerPolicy: 'no-referrer' })
  });
  const manifestBytes = await fetchShard(storedEntry(manifestEntry, url.href, MAX_MANIFEST_BYTES), signal);
  const manifest = JSON.parse(utf8.decode(manifestBytes));
  const { repositories, columns, quarantine } = parseManifest(manifest, url);
  const isQuarantinedCell = (crs, i, j) => quarantine.has(crs + '/' + cellKey(i, j));
  const plans = new WeakSet();
  const columnCache = createCache(CACHE_COLUMNS, CACHE_COLUMN_BYTES);
  const cellCache = createCache(CACHE_CELLS, CACHE_CELL_BYTES, CACHE_CELL_ROWS);
  const activeReads = new Set();
  let peakActiveReads = 0;
  let foregroundCalls = 0;
  let background = null;

  async function readWithinBudget(read, signal) {
    while (activeReads.size >= CONCURRENT_SHARDS) {
      signal?.throwIfAborted();
      await Promise.race(activeReads);
    }
    signal?.throwIfAborted();
    const operation = read();
    const done = operation.then(() => {}, () => {});
    activeReads.add(done);
    peakActiveReads = Math.max(peakActiveReads, activeReads.size);
    try {
      return await operation;
    } finally {
      activeReads.delete(done);
    }
  }

  async function makePlan({ crs, center, width = MAX_WINDOW_METRES, signal } = {}) {
    signal?.throwIfAborted();
    need(CRS.has(crs) && Number.isFinite(width) && width > 0 && width <= MAX_WINDOW_METRES, 'unsupported window');
    const wanted = regionalWindow(center, { pitch: PITCH, width, maxTiles: MAX_CELL_COUNT });
    const selectedColumns = [...new Set(wanted.map(tile => tile.i))].filter(i => columns.has(crs + '/' + i));
    const loaded = new Map(await readBatches(selectedColumns, async (i, activeSignal) => {
      const key = crs + '/' + i;
      const cached = columnCache.get(key);
      if (cached) return [i, cached];
      const entry = columns.get(key);
      const bytes = await readWithinBudget(() => fetchShard(entry, activeSignal), activeSignal);
      activeSignal.throwIfAborted();
      const column = parseColumn(bytes, { crs, i }, repositories);
      columnCache.set(key, column, bytes.length * 3 + 65_536);
      return [i, column];
    }, signal));

    const cells = [];
    const missingCells = [];
    const affectedCells = [];
    let bytes = 0;
    let parts = 0;
    for (const { i, j } of wanted) {
      if (isQuarantinedCell(crs, i, j)) affectedCells.push(Object.freeze({ crs, i, j }));
      const cell = loaded.get(i)?.get(j);
      if (cell) {
        cells.push(cell);
        bytes += cell.bytes;
        parts += cell.parts.length;
      } else {
        missingCells.push(Object.freeze({ crs, i, j }));
      }
    }
    need(bytes <= MAX_WINDOW_BYTES, 'window transport exceeds budget');
    const plan = Object.freeze({
      generation: manifest.generation, crs, center: Object.freeze([...center]), width,
      cells: Object.freeze(cells), missingCells: Object.freeze(missingCells),
      affectedCells: Object.freeze(affectedCells), bytes, parts
    });
    plans.add(plan);
    return plan;
  }

  function orderedCells(plan, order) {
    need(plans.has(plan), 'foreign or invalid window plan');
    const ordered = order ? order(plan.cells) : plan.cells;
    need(Array.isArray(ordered) && ordered.length === plan.cells.length, 'cell order must preserve exact selection');
    const allowed = new Map(plan.cells.map(cell => [cellKey(cell.i, cell.j), cell]));
    return ordered.map(cell => {
      const key = cellKey(cell?.i, cell?.j);
      const match = allowed.get(key);
      need(match && match.crs === cell.crs, 'duplicate or foreign ordered cell');
      allowed.delete(key);
      return match;
    });
  }

  async function loadCell(cell, key, signal) {
    let rows = 0;
    const records = (await readBatches(cell.parts, async (part, activeSignal) => {
      return await readWithinBudget(async () => {
        const bytes = await fetchShard(part, activeSignal);
        const decoded = await decodePart(bytes, { signal: activeSignal });
        rows += decoded.length;
        need(rows <= MAX_CELL_ROWS, 'cell row budget exceeded');
        return decoded;
      }, activeSignal);
    }, signal)).flat();
    signal?.throwIfAborted();
    const estimatedBytes = validateRecords(records, cell);
    Object.freeze(records);
    cellCache.set(key, records, estimatedBytes, records.length);
    return records;
  }

  async function planWindow(options) {
    foregroundCalls++;
    background?.abort();
    try {
      return await makePlan(options);
    } finally {
      foregroundCalls--;
    }
  }

  async function* readCells(plan, { signal, order } = {}) {
    foregroundCalls++;
    background?.abort();
    try {
      for (const cell of orderedCells(plan, order)) {
        signal?.throwIfAborted();
        const key = cell.crs + '/' + cellKey(cell.i, cell.j);
        const records = cellCache.get(key) ?? await loadCell(cell, key, signal);
        yield { ...cell, records };
      }
    } finally {
      foregroundCalls--;
    }
  }

  // Caller updates the moving AOI and supplies a Kuiper or forward-corridor order.
  async function prefetchWindow({ crs, center, width = PREFETCH_WIDTH, signal } = {}, { order } = {}) {
    signal?.throwIfAborted();
    need(width <= PREFETCH_WIDTH, 'prefetch exceeds 10 km window');
    if (foregroundCalls) return { status: 'deferred', plannedCells: 0, warmedCells: 0, fetchedBytes: 0 };
    background?.abort();
    const request = new AbortController();
    background = request;
    const activeSignal = signal ? AbortSignal.any([signal, request.signal]) : request.signal;
    let plannedCells = 0;
    let warmedCells = 0;
    let fetchedBytes = 0;
    try {
      const plan = await makePlan({ crs, center, width, signal: activeSignal });
      plannedCells = plan.cells.length;
      for (const cell of orderedCells(plan, order)) {
        activeSignal.throwIfAborted();
        if (isQuarantinedCell(crs, cell.i, cell.j)) continue;
        const key = crs + '/' + cellKey(cell.i, cell.j);
        if (cellCache.get(key)) continue;
        if (fetchedBytes + cell.bytes > PREFETCH_BYTES) break;
        fetchedBytes += cell.bytes;
        await loadCell(cell, key, activeSignal);
        warmedCells++;
        // Give the UI an opportunity to process a new fix or stop action between cells.
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      activeSignal.throwIfAborted();
      return { status: 'complete', plannedCells, warmedCells, fetchedBytes };
    } catch (error) {
      if (activeSignal.aborted) return { status: 'cancelled', plannedCells, warmedCells, fetchedBytes };
      throw error;
    } finally {
      if (background === request) background = null;
    }
  }

  return Object.freeze({
    generation: manifest.generation, revision: manifestEntry.sha256, planWindow, readCells, isQuarantinedCell, prefetchWindow,
    cacheSnapshot: () => ({
      cells: cellCache.snapshot(), columns: columnCache.snapshot(), activeReads: activeReads.size, peakActiveReads
    }),
    async *openWindow(options) {
      yield* readCells(await planWindow(options), options);
    }
  });
}
