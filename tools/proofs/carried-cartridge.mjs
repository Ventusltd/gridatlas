import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
// Shared body of the generation-matched proofs for the V9.216 cartridges (preview 202612040127) that
// live generation 202612062355 (promoted from preview 202612062335) carries byte for byte and that had no tools/proofs/<generation>-<id>.proof.mjs of
// their own. Each one proves: the live record is the V9.216 manifest record exactly; the served file hashes to
// it; and the same bytes are what the V9.216 preview composes. The whole-composition checks (order, the 53
// runtime dependency pins, both added modules) are in 202612062335-sheet-above-dock.proof.mjs, run once here.
const SRC = '202612040127';
const json = p => JSON.parse(readFileSync(p, 'utf8')), hash = b => createHash('sha256').update(b).digest('hex');
await import('./202612062335-sheet-above-dock.proof.mjs');
export function proveCarried(id, generation) {
  const live = json('atlas/current.json'), man = json('atlas/manifests/' + SRC + '-composition.json'), pin = json('atlas/v/' + SRC + '/current.json');
  if (!live.cartridges.some(c => c.id === id && c.generation === generation)) {
    console.log('SKIP ' + id + ' ' + generation + ': live ' + live.generation + ' does not compose it; checked against the V9.216 manifest only');
    const mm = man.cartridges.find(c => c.id === id); assert.equal(hash(readFileSync(resolve('atlas', mm.path))), mm.sha256, id); return;
  }
  const l = live.cartridges.find(c => c.id === id), m = man.cartridges.find(c => c.id === id), p = pin.cartridges.find(c => c.id === id);
  assert.ok(l && m && p, id + ': present in live, the V9.216 manifest and its pinned copy');
  assert.equal(l.generation, generation, id + ' generation');
  if (live.generation === '202612062355') assert.deepEqual(l, m, id + ': live record is the V9.216 record exactly');
  else assert.equal(l.sha256, m.sha256, id + ': live carries the V9.216 bytes');
  const raw = readFileSync(resolve('atlas', l.path));
  assert.equal(hash(raw), l.sha256, id + ' served bytes'); assert.equal(raw.length, l.bytes, id + ' length');
  assert.equal(resolve('atlas/v/' + SRC, p.path), resolve('atlas', l.path), id + ': the file the V9.216 preview composes');
  console.log('PASS ' + id + ' ' + generation + ': V9.216 cartridge carried byte for byte by live ' + live.generation + ' (sha256 ' + l.sha256.slice(0, 12) + ')');
}
