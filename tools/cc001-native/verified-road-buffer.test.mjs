// CC001-ROAD-A06: isolated contract probe, not a production cartridge.
// Caller supplies an admitted buffer; reserve for the private copy and decoder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';

export async function queryAdmittedRoadBuffer({ runtime, bytes, expectedBytes, sha256, signal, crypto = globalThis.crypto }) {
  const check = () => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
  check();
  if (!(bytes instanceof Uint8Array) || !Number.isSafeInteger(expectedBytes) || expectedBytes <= 0 || bytes.byteLength !== expectedBytes || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error('Invalid partition receipt');
  // Copy before await: a caller cannot mutate the bytes between digest and registration.
  const admitted = new Uint8Array(bytes);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', admitted))].map(x => x.toString(16).padStart(2, '0')).join('');
  if (digest !== sha256) throw new Error('Partition SHA-256 mismatch');
  check();
  if (!runtime?.promise) throw new Error('Shared runtime unavailable');
  const { database } = await runtime.promise;
  check();
  const name = `cc001_road_${crypto.randomUUID().replaceAll('-', '')}.parquet`;
  let registered = false;
  let connection;
  try {
    await database.registerFileBuffer(name, admitted);
    registered = true;
    check();
    connection = await database.connect();
    check();
    // Provisional A03 schema: schema changes require explicit reconciliation.
    const result = await connection.query(`SELECT record_type, osm_id, source_ordinal, record_json FROM read_parquet('${name}') ORDER BY record_type, source_ordinal`);
    check();
    return result.toArray().map(row => typeof row.toJSON === 'function' ? row.toJSON() : row);
  } finally {
    try { if (connection) await connection.close(); }
    finally { if (registered) await database.dropFile(name); }
  }
}

const bytes = new Uint8Array([1, 2, 3]); // synthetic bytes, not a Parquet artifact
const hash = '039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81';
function harness({ queryError = false, closeError = false, onRegister } = {}) {
  const log = [];
  let actual;
  let registeredName;
  const database = {
    async registerFileBuffer(name, buffer) { registeredName = name; actual = [...buffer]; log.push('register'); onRegister?.(); },
    async connect() { log.push('connect'); return {
      async query(sql) { log.push('query'); assert.ok(sql.includes(`read_parquet('${registeredName}')`)); if (queryError) throw new Error('query failure'); return { toArray: () => [{ osm_id: '123' }] }; },
      async close() { log.push('close'); if (closeError) throw new Error('close failure'); }
    }; },
    async dropFile(name) { assert.equal(name, registeredName); log.push('drop'); }
  };
  return { log, get actual() { return actual; }, runtime: { promise: Promise.resolve({ database }) } };
}
const options = h => ({ runtime: h.runtime, bytes, expectedBytes: 3, sha256: hash, crypto: webcrypto });
test('queries the verified registered bytes, closes only its own connection and drops its temporary file', async () => {
  const h = harness();
  assert.deepEqual(await queryAdmittedRoadBuffer(options(h)), [{ osm_id: '123' }]);
  assert.deepEqual(h.actual, [1, 2, 3]);
  assert.deepEqual(h.log, ['register', 'connect', 'query', 'close', 'drop']);
});
test('rejects wrong length and digest before touching the runtime', async () => {
  const h = harness();
  await assert.rejects(queryAdmittedRoadBuffer({ ...options(h), expectedBytes: 4 }), /receipt/);
  await assert.rejects(queryAdmittedRoadBuffer({ ...options(h), sha256: '0'.repeat(64) }), /SHA-256/);
  assert.deepEqual(h.log, []);
});
test('mutating caller bytes after invocation cannot change registered bytes', async () => {
  const h = harness(); const input = new Uint8Array(bytes);
  const pending = queryAdmittedRoadBuffer({ ...options(h), bytes: input }); input.fill(9);
  await pending; assert.deepEqual(h.actual, [1, 2, 3]);
});
test('absence of existing shared runtime fails closed', async () => {
  const h = harness();
  await assert.rejects(queryAdmittedRoadBuffer({ ...options(h), runtime: null }), /Shared runtime unavailable/);
  assert.deepEqual(h.log, []);
});
test('query and close failures still release the registered file', async () => {
  for (const config of [{ queryError: true }, { closeError: true }]) {
    const h = harness(config);
    await assert.rejects(queryAdmittedRoadBuffer(options(h)), /failure/);
    assert.deepEqual(h.log, ['register', 'connect', 'query', 'close', 'drop']);
  }
});
test('cancellation before registration and after registration never queries stale bytes', async () => {
  const a = new AbortController(); a.abort(); const h = harness();
  await assert.rejects(queryAdmittedRoadBuffer({ ...options(h), signal: a.signal }), { name: 'AbortError' });
  assert.deepEqual(h.log, []);
  const b = new AbortController(); const k = harness({ onRegister: () => b.abort() });
  await assert.rejects(queryAdmittedRoadBuffer({ ...options(k), signal: b.signal }), { name: 'AbortError' });
  assert.deepEqual(k.log, ['register', 'drop']);
});
