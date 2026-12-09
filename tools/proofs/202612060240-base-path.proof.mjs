import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
// Self-contained integrity proof for the base-path development preview (custom domain
// gridatlas.globalgrid2050.com). The preview is the V9.197 composition plus one
// additive module. Two states are accepted:
//   preview  - production files are pinned unchanged (draft PR A);
//   promoted - atlas/current.json composes exactly the preview's cartridges, the
//              base-path module byte for byte (draft PR B, owner merges).
const gen = '202612060240', base = 'atlas/v/' + gen, ADDED = 'base-path';
const read = p => readFileSync(p), json = p => JSON.parse(read(p)), hash = b => createHash('sha256').update(b).digest('hex');
const blob = p => { const b = read(p); return createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + b.length + '\0'), b])).digest('hex'); };
const a = json(base + '/current.json'), m = json('atlas/manifests/' + gen + '-composition.json'), live = json('atlas/current.json');
assert.equal(a.schema, 'gridatlas.current.v2');
assert.equal(a.generation, gen); assert.equal(m.generation, gen);
assert.equal(m.acceptance, 'UNVERIFIED'); assert.equal(m.candidate_status, 'DEVELOPMENT_ONLY');
const promoted = live.cartridge_order.includes(ADDED);
const V9197 = '202611222343';
assert.equal(a.previous_generation, V9197);
// Exactly the V9.197 order with one module after the streaming bridge.
// A later live generation that carries this module byte for byte in the same place on another
// composition (202612062355, promoted from 202612062335: V9.216 plus base-path, Drone View and sheet-above-dock; its own proof checks the rest).
const LATER = ['202612062355','202612082107','202612082246','202612090340'].includes(live.generation);
if (promoted && LATER) {
  const lp = live.cartridges.find(c => c.id === ADDED), ap = a.cartridges.find(c => c.id === ADDED);
  assert.equal(lp.sha256, ap.sha256); assert.equal(lp.slot, 'after-cartridge'); assert.equal(lp.after, 'streaming-parquet-bridge');
  assert.equal(live.cartridge_order[live.cartridge_order.indexOf('streaming-parquet-bridge') + 1], ADDED);
  assert.equal(resolve('atlas', lp.path), resolve(base, ap.path), 'promoted module is the preview module file');
} else if (promoted) {
  assert.notEqual(live.generation, gen, 'promotion is its own generation');
  assert.equal(live.previous_generation, V9197, 'promotion supersedes V9.197 directly');
  assert.deepEqual(live.cartridge_order, a.cartridge_order, 'promoted order is the preview order');
  const lp = live.cartridges.find(c => c.id === ADDED), ap = a.cartridges.find(c => c.id === ADDED);
  assert.equal(lp.sha256, ap.sha256); assert.equal(lp.slot, 'after-cartridge'); assert.equal(lp.after, 'streaming-parquet-bridge');
  assert.equal(resolve('atlas', lp.path), resolve(base, ap.path), 'promoted module is the preview module file');
  assert.ok(existsSync('atlas/manifests/' + live.generation + '-composition.json'), 'promotion manifest');
} else {
  assert.equal(live.generation, V9197);
  assert.deepEqual(a.cartridge_order.filter(id => id !== ADDED), live.cartridge_order);
}
assert.equal(a.cartridge_order[a.cartridge_order.indexOf('streaming-parquet-bridge') + 1], ADDED);
assert.deepEqual(a.cartridges.map(c => c.id).sort(), [...a.cartridge_order].sort());
const added = a.cartridges.find(c => c.id === ADDED);
assert.equal(added.slot, 'after-cartridge'); assert.equal(added.after, 'streaming-parquet-bridge');
for (const c of a.cartridges) {
  const file = resolve(base, c.path), d = m.cartridges.find(x => x.id === c.id);
  assert.ok(existsSync(file), 'missing cartridge ' + c.id);
  const raw = read(file);
  assert.equal(hash(raw), c.sha256, c.id);
  if (c.id === ADDED) assert.equal(raw.length, c.bytes, c.id); // live records carry historical byte notes; sha256 is the identity
  assert.ok(d, 'manifest lacks ' + c.id); assert.equal(d.sha256, c.sha256, c.id); assert.equal(resolve(base, c.path), resolve('atlas', d.path), c.id);
  if (c.id !== ADDED && !LATER) {
    const l = live.cartridges.find(x => x.id === c.id);
    assert.equal(l.sha256, c.sha256, 'live cartridge carried byte for byte: ' + c.id);
  }
}
assert.equal(resolve(base, a.shell.index), resolve('atlas', live.shell.index), 'same immutable shell');
assert.equal(read(base + '/index.html').toString(), read('atlas/index.html').toString(), 'loader is the live loader byte for byte');
// Production unchanged: pointer (preview state only), loader, homepage.
if (!promoted) assert.equal(blob('atlas/current.json'), '7b4174dfeafaa7cd80df215e070a77deee7a1e1a', 'production pointer blob');
assert.equal(blob('atlas/index.html'), 'aeb2936aae54c82d1a7f216924d58eaa771bae4d', 'production loader blob');
assert.equal(blob('index.html'), '845cbfe718c0827b63bd6c8eddf30c7bbb2a8529', 'homepage blob');
assert.equal(live.composition_version, live.generation === '202612090340' ? 'v9.216.3' : live.generation === '202612082246' ? 'v9.216.2' : live.generation === '202612082107' ? 'v9.216.1' : LATER ? 'v9.216' : 'v9.197');
// The module behaves under both bases (node:vm, shipped bytes).
const t = spawnSync(process.execPath, ['--test', 'tools/custom-domain/base-path.test.mjs'], {encoding: 'utf8'});
assert.equal(t.status, 0, t.stdout + t.stderr);
const pass = /# pass (\d+)/.exec(t.stdout)?.[1];
console.log('Base-path preview ' + gen + ': ' + a.cartridges.length + ' cartridges hash-verified (' + (a.cartridges.length - 1) + ' live, 1 added); base-path suite ' + pass + ' pass; ' + (LATER ? 'carried byte for byte by live generation ' + live.generation + '.' : promoted ? 'promoted as live generation ' + live.generation + '.' : 'V9.197 production unchanged.'));
