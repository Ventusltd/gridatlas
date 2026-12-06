import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';
// Self-contained integrity proof for the Grid Highway navigate development preview (generation 202612061500):
// the V9.216 preview (202612040127) composition byte-identical plus two appended cartridges. Development only.
const gen = '202612061500', prev = '202612040127', base = 'atlas/v/' + gen, APPEND = ['gridnav-core', 'gridnav-navigate'];
const CORE_SHA256 = '7d9e1862ec8e914c77dd72813dcb8e7d72ed1509be27b482ef3f84912f68f5d5'; // lane CONTRACT gridnav-core.js 1.0.0
const read = p => readFileSync(p), json = p => JSON.parse(read(p)), hash = b => createHash('sha256').update(b).digest('hex');
const a = json(base + '/current.json'), m = json('atlas/manifests/' + gen + '-composition.json'), p = json('atlas/v/' + prev + '/current.json');
assert.equal(a.schema, 'gridatlas.current.v2'); assert.equal(a.generation, gen); assert.equal(m.generation, gen);
assert.equal(a.previous_generation, prev);
assert.equal(m.acceptance, 'UNVERIFIED'); assert.equal(m.candidate_status, 'DEVELOPMENT_ONLY');
assert.deepEqual(a.cartridge_order, [...p.cartridge_order, ...APPEND], 'V9.216 order kept, two cartridges appended');
assert.deepEqual(a.cartridges.slice(0, p.cartridges.length), p.cartridges, 'V9.216 cartridges byte-identical');
assert.deepEqual(a.cartridges.map(c => c.id).sort(), [...a.cartridge_order].sort());
for (const c of a.cartridges) {
  const file = resolve(base, c.path), d = m.cartridges.find(x => x.id === c.id);
  assert.ok(existsSync(file), 'missing cartridge ' + c.id);
  const raw = read(file);
  assert.equal(hash(raw), c.sha256, c.id); assert.equal(raw.length, c.bytes, c.id);
  assert.ok(d, 'manifest lacks ' + c.id); assert.equal(d.sha256, c.sha256, c.id); assert.equal(resolve(base, c.path), resolve('atlas', d.path), c.id);
}
assert.deepEqual(m.runtime_dependency_pins, a.runtime_dependency_pins);
for (const pin of a.runtime_dependency_pins) {
  assert.ok(existsSync(pin.path), 'missing pin ' + pin.path);
  const raw = read(pin.path); assert.equal(hash(raw), pin.sha256, pin.path); assert.equal(raw.length, pin.bytes, pin.path);
}
// Vendored core: verbatim and pinned.
const core = read('atlas/modules/gridnav-core.js');
assert.equal(hash(core), CORE_SHA256, 'gridnav-core.js is the lane CONTRACT 1.0.0 file byte-for-byte');
const ctx = {}; ctx.self = ctx; vm.runInNewContext(core.toString(), ctx);
assert.equal(ctx.GRIDNAV.version, '1.0.0'); assert.equal(ctx.GRIDNAV.R_KM, 6378.137);
// The navigate cartridge pins the graph it loads and never carries a second Earth radius.
const nav = read('atlas/modules/' + gen + '-gridnav-navigate.js').toString();
const graphPin = a.runtime_dependency_pins.find(x => x.path === 'tools/gridnav/pilot-graph.json');
assert.ok(graphPin && nav.includes(graphPin.sha256), 'cartridge GRAPH_SHA256 equals the pinned graph');
assert.ok(!/6371/.test(nav), 'no 6371 constant');
assert.ok(nav.includes('Illustrative network model from public data. Not live telemetry, not a connection study.'));
assert.equal(read(base + '/index.html').toString(), read('atlas/v/' + prev + '/index.html').toString(), 'same loader as V9.216 preview');
// Production untouched.
const prod = read('atlas/current.json');
assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + prod.length + '\0'), prod])).digest('hex'), '7b4174dfeafaa7cd80df215e070a77deee7a1e1a', 'production blob');
assert.equal(json('atlas/current.json').composition_version, 'v9.197');
console.log('Grid Highway navigate preview ' + gen + ': ' + a.cartridges.length + ' cartridges and ' + a.runtime_dependency_pins.length + ' pins hash-verified; gridnav-core 1.0.0 verbatim; development only; V9.197 production unchanged.');
