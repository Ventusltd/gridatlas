import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
// Self-contained integrity proof for the V9.224 (PILOTNAV) development preview: needs no predecessor
// generation on disk, so it also holds on main where only this preview's files are added.
const gen = '202612060150', base = 'atlas/v/' + gen, APPEND = ["pilotnav-flight", "pilotnav-basemap", "pilotnav-screening", "pilotnav-substations", "pilotnav-view"];
const read = p => readFileSync(p), json = p => JSON.parse(read(p)), hash = b => createHash('sha256').update(b).digest('hex');
const a = json(base + '/current.json'), m = json('atlas/manifests/' + gen + '-composition.json');
assert.equal(a.schema, 'gridatlas.current.v2');
assert.equal(a.generation, gen); assert.equal(m.generation, gen);
assert.equal(a.composition_version, 'v9.224'); assert.equal(m.version, 'v9.224');
assert.equal(m.acceptance, 'UNVERIFIED'); assert.equal(m.candidate_status, 'DEVELOPMENT_ONLY');
assert.equal(a.cartridges.length, 19 + APPEND.length); assert.deepEqual(a.cartridges.map(c => c.id).sort(), [...a.cartridge_order].sort());
for (const id of APPEND) assert.ok(a.cartridge_order.includes(id), id);
for (const c of a.cartridges) {
  const file = resolve(base, c.path), d = m.cartridges.find(x => x.id === c.id);
  assert.ok(existsSync(file), 'missing cartridge ' + c.id);
  const raw = read(file);
  assert.equal(hash(raw), c.sha256, c.id); assert.equal(raw.length, c.bytes, c.id);
  assert.ok(d, 'manifest lacks ' + c.id); assert.equal(d.sha256, c.sha256, c.id); assert.equal(resolve(base, c.path), resolve('atlas', d.path), c.id);
}
assert.deepEqual(m.runtime_dependency_pins, a.runtime_dependency_pins);
for (const p of a.runtime_dependency_pins) {
  assert.ok(existsSync(p.path), 'missing pin ' + p.path);
  const raw = read(p.path); assert.equal(hash(raw), p.sha256, p.path); assert.equal(raw.length, p.bytes, p.path);
}
assert.ok(read(base + '/index.html').toString().includes("fetch('./current.json'"), 'loader reads its own current.json');
const prod = read('atlas/current.json');
assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + prod.length + '\0'), prod])).digest('hex'), '7b4174dfeafaa7cd80df215e070a77deee7a1e1a', 'production blob');
assert.equal(json('atlas/current.json').composition_version, 'v9.197');
console.log('V9.224 preview integrity: ' + a.cartridges.length + ' cartridges and ' + a.runtime_dependency_pins.length + ' pins hash-verified; development only; V9.197 production unchanged.');
