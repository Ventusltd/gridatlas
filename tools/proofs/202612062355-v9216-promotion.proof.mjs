import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
// Promotion proof for live generation 202612062355 (V9.216 plus base-path, Drone View hand-off and sheet-above-dock).
// The pinned copy atlas/v/202612062355/ is the live pointer with paths rebased one
// folder deeper; the composition is the one proved by preview 202612062335's proof, which runs here too.
await import('./202612062335-sheet-above-dock.proof.mjs');
const G = '202612062355', json = p => JSON.parse(readFileSync(p, 'utf8'));
const live = json('atlas/current.json'), pin = json('atlas/v/' + G + '/current.json'), man = json('atlas/manifests/' + G + '-composition.json');
if (live.generation === G) {
  assert.equal(live.composition_manifest, './manifests/' + G + '-composition.json');
  assert.ok(readFileSync('STATE.md', 'utf8').includes('`' + G + ' · '), 'STATE.md names the live generation');
}
assert.equal(pin.generation, G); assert.equal(man.generation, G);
assert.equal(man.acceptance.status, 'pending_owner_acceptance', 'no acceptance is recorded by the promotion itself');
for (const c of [live, man]) {
  if (c === live && live.generation !== G) continue;
  assert.deepEqual(c.cartridge_order, pin.cartridge_order);
  for (const id of c.cartridge_order) {
    const a = c.cartridges.find(x => x.id === id), b = pin.cartridges.find(x => x.id === id);
    assert.equal(a.sha256, b.sha256, id);
    assert.equal(resolve('atlas', a.path), resolve('atlas/v/' + G, b.path), id + ' same file');
  }
}
assert.equal(readFileSync('atlas/v/' + G + '/index.html', 'utf8'), readFileSync('atlas/index.html', 'utf8'), 'pinned loader is the live loader');
console.log('Promotion ' + G + ': pointer, pinned copy and manifest compose the same ' + pin.cartridge_order.length + ' files; acceptance pending (owner).');
assert.equal(man.promoted_from_preview, './v/202612062335/current.json');
assert.deepEqual(JSON.parse(readFileSync('atlas/v/202612062335/current.json', 'utf8')).cartridge_order, pin.cartridge_order, 'promoted unchanged from the preview');
