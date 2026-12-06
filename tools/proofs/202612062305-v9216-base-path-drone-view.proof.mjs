import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {deriveCurrent, rerootForPreview} from '../release/lib.mjs';
// Integrity proof for development preview 202612062305: the V9.216 composition
// (202612040127, the owner's preferred preview) byte for byte, plus the base-path
// module (202612060240) straight after streaming-parquet-bridge, as in live
// generation 202612061623, plus the Drone View hand-off module (202612061920,
// pull request 174) last, after g203-compact-panel. Two states are accepted:
//   preview  - atlas/current.json is still 202612061623 (production unchanged);
//   promoted - atlas/current.json is this generation, written from its manifest.
const G = '202612062305', SRC = '202612040127', BP = '202612060240', DV = '202612061920', PRED = '202612061623', ADDED = 'base-path', DRONE = 'drone-view-handoff';
const read = p => readFileSync(p), json = p => JSON.parse(read(p)), hash = b => createHash('sha256').update(b).digest('hex');
const base = 'atlas/v/' + G;
const pin = json(base + '/current.json'), man = json('atlas/manifests/' + G + '-composition.json');
const srcMan = json('atlas/manifests/' + SRC + '-composition.json'), bpMan = json('atlas/manifests/' + BP + '-composition.json'), dvMan = json('atlas/manifests/' + DV + '-composition.json');
const src = json('atlas/v/' + SRC + '/current.json'), bp = json('atlas/v/' + BP + '/current.json'), live = json('atlas/current.json');
assert.equal(pin.schema, 'gridatlas.current.v2');
assert.equal(pin.generation, G); assert.equal(man.generation, G);
assert.equal(man.parent_generation, SRC); assert.equal(man.previous_generation, PRED);
assert.equal(man.acceptance.status, 'UNVERIFIED'); assert.equal(man.acceptance.full_application_copies_created, 0); assert.equal(man.candidate_status, 'DEVELOPMENT_ONLY');
// The pinned pointer is the manifest re-rooted: the preview tested is what would go live.
assert.equal(read(base + '/current.json').toString(), rerootForPreview(deriveCurrent(read('atlas/manifests/' + G + '-composition.json').toString())));
// Order: exactly V9.216's, with base-path straight after streaming-parquet-bridge and the Drone View hand-off last.
assert.deepEqual(pin.cartridge_order, ['streaming-parquet-bridge', ADDED, ...src.cartridge_order.slice(1), DRONE]);
assert.equal(pin.cartridge_order[pin.cartridge_order.indexOf('streaming-parquet-bridge') + 1], ADDED);
assert.deepEqual(pin.cartridges.map(c => c.id).sort(), [...pin.cartridge_order].sort());
for (const c of pin.cartridges) {
  const file = resolve(base, c.path), raw = read(file);
  assert.equal(hash(raw), c.sha256, c.id);
  assert.equal(raw.length, c.bytes, c.id);
  const d = man.cartridges.find(x => x.id === c.id);
  assert.equal(resolve('atlas', d.path), file, c.id); assert.equal(d.sha256, c.sha256, c.id);
  // Every manifest record carried unchanged: V9.216's for its 19, 202612060240's for base-path,
  // 202612061920's for the Drone View hand-off with only its anchor moved to the last cartridge.
  const from = (c.id === ADDED ? bpMan : c.id === DRONE ? dvMan : srcMan).cartridges.find(x => x.id === c.id);
  assert.deepEqual(d, c.id === DRONE ? {...from, after: src.cartridge_order.at(-1)} : from, 'carried record ' + c.id);
}
const added = pin.cartridges.find(c => c.id === ADDED);
assert.equal(added.slot, 'after-cartridge'); assert.equal(added.after, 'streaming-parquet-bridge');
assert.equal(added.sha256, live.cartridges.find(c => c.id === ADDED)?.sha256 ?? added.sha256, 'base-path is the module live composes');
const drone = pin.cartridges.find(c => c.id === DRONE);
assert.equal(drone.slot, 'after-cartridge'); assert.equal(drone.after, 'g203-compact-panel'); assert.equal(drone.immutable_shell_modified, false);
assert.ok(drone.bytes <= drone.byte_budget);
// The lines of this composition's own cartridges that the hand-off joins (pinned in 202612061920's proof against V9.197).
const text = id => read(resolve(base, pin.cartridges.find(c => c.id === id).path)).toString('utf8');
const menu = text('substation-intelligence'), sld = text('sld-sandbox'), search = text('uk-gazetteer-flyto');
for (const line of ["var BAR_ID = 'gridatlas-menu-bar';", "var MENUS = ['File', 'Edit', 'View', 'Scope', 'Grid', 'About'];", "title.className = 'gm-title';",
  '.maplibregl-popup.gridatlas-min .maplibregl-popup-content > *:not(.gridatlas-card-bar){display:none !important}',
  'activePopup = new maplibregl.Popup({ maxWidth: maxWidth || POPUP_MAX_WIDTH })']) assert.ok(menu.includes(line), 'substation-intelligence lacks: ' + line);
for (const line of ["bar.className = 'gridatlas-card-bar';", 'content.insertBefore(bar, content.firstChild);', "if (arriveMinimised) popup.classList.add('gridatlas-min');",
  'arrivalFallbackPopup = new gl.Popup(', "const rawLat = q.get('latitude');", "const rawLon = q.get('longitude');", "const rawZoom = q.get('zoom');"]) assert.ok(sld.includes(line), 'sld-sandbox lacks: ' + line);
assert.ok(search.includes('window.__GRIDATLAS_V9_MAP__ = instance;') && search.includes('locationPopup = new window.maplibregl.Popup('), 'gazetteer map handle or popup');
// Runtime dependency pins carried and still hashing.
assert.deepEqual(pin.runtime_dependency_pins, src.runtime_dependency_pins);
for (const p of pin.runtime_dependency_pins) { const b = read(p.path); assert.equal(hash(b), p.sha256, p.path); assert.equal(b.length, p.bytes, p.path); }
// Same shell, same loader as V9.216 and as production.
assert.deepEqual(pin.shell, src.shell);
assert.equal(read(base + '/index.html').toString(), read('atlas/v/' + SRC + '/index.html').toString(), 'loader is V9.216 loader');
assert.equal(read(base + '/index.html').toString(), read('atlas/index.html').toString(), 'loader is the live loader');
const promoted = live.generation === G;
if (promoted) {
  assert.equal(read('atlas/current.json').toString(), deriveCurrent(read('atlas/manifests/' + G + '-composition.json').toString()), 'live pointer written from the manifest');
  assert.ok(read('STATE.md').toString().includes('`' + G + ' · '), 'STATE.md names the live generation');
} else if (live.generation !== PRED) {
  // A later live generation carries both added modules byte for byte (202612062335's promotion).
  for (const id of [ADDED, DRONE]) assert.equal(live.cartridges.find(c => c.id === id)?.sha256, pin.cartridges.find(c => c.id === id).sha256, 'live carries ' + id);
} else {
  assert.ok(existsSync('atlas/manifests/' + PRED + '-composition.json'));
}
const t = spawnSync(process.execPath, ['--test', 'tools/custom-domain/base-path.test.mjs'], {encoding: 'utf8'});
assert.equal(t.status, 0, t.stdout + t.stderr);
const pass = /# pass (\d+)/.exec(t.stdout)?.[1];
const h = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tools/drone-view-handoff/handoff.test.mjs'], {encoding: 'utf8'});
assert.equal(h.status, 0, h.stdout + h.stderr);
const dpass = /^# pass (\d+)$/m.exec(h.stdout)?.[1];
console.log('Preview ' + G + ': ' + pin.cartridges.length + ' cartridges hash-verified (19 from ' + SRC + ', base-path from ' + BP + ', drone-view-handoff from ' + DV + '); ' +
  pin.runtime_dependency_pins.length + ' runtime pins; base-path suite ' + pass + ' pass; hand-off suite ' + dpass + ' pass; ' + (promoted ? 'live generation ' + G + '.' : live.generation === PRED ? 'production ' + PRED + ' unchanged.' : 'carried by live ' + live.generation + '.'));
