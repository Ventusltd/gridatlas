import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {deriveCurrent, rerootForPreview} from '../release/lib.mjs';
// Integrity proof for development preview 202612062335, and the generation-matched proof of its one new cartridge,
// sheet-above-dock. The composition is preview 202612062305's plus that module: the V9.216 composition
// (202612040127, the owner's preferred preview) byte for byte, plus the base-path
// module (202612060240) straight after streaming-parquet-bridge, as in live
// generation 202612061623, plus the Drone View hand-off module (202612061920,
// pull request 174) after g203-compact-panel, plus sheet-above-dock (cut here) last: on a phone the card sheet
// sits above V9.216's compact dock, so its bar's controls can be tapped. Two states are accepted:
//   preview  - atlas/current.json is still 202612061623 (production unchanged);
//   promoted - atlas/current.json is this generation, written from its manifest.
const G = '202612062335', SRC = '202612040127', BP = '202612060240', DV = '202612061920', PRED = '202612061623', ADDED = 'base-path', DRONE = 'drone-view-handoff', SAD = 'sheet-above-dock';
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
assert.deepEqual(pin.cartridge_order, ['streaming-parquet-bridge', ADDED, ...src.cartridge_order.slice(1), DRONE, SAD]);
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
  if (c.id === SAD) continue;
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
// The new cartridge: cut here, after the hand-off, nothing but CSS and an inset.
const sad = pin.cartridges.find(c => c.id === SAD);
assert.equal(sad.generation, G); assert.equal(sad.slot, 'after-cartridge'); assert.equal(sad.after, DRONE); assert.equal(sad.immutable_shell_modified, false);
assert.equal(sad.path, '../../modules/' + G + '-sheet-above-dock.js');
const sadSrc = read(resolve(base, sad.path)).toString('utf8');
for (const banned of ['fetch(', 'XMLHttpRequest', 'localStorage', 'sessionStorage', 'indexedDB', 'beforeunload', 'unload', 'display:none', '.remove()'])
  assert.ok(!sadSrc.includes(banned), 'sheet-above-dock must not use ' + banned);
// It never touches the dock's own style: the only selectors it writes are the sheet's.
assert.ok(!/#g203-native-dock[^']*\{/.test(sadSrc), 'no rule for the dock itself');
assert.ok(sadSrc.includes("'html.gridatlas-sheet-open.' + CLASS + ' .maplibregl-popup.gridatlas-sheet{bottom:var(' + VAR + ',0px) !important}'"));
// The sheet rule it overrides is the one V9.216 composes (g203-regional-native-viewport, substation-intelligence slot).
assert.ok(text('substation-intelligence').includes('html.gridatlas-sheet-open .maplibregl-popup.gridatlas-sheet{'), 'V9.216 sheet rule moved');
assert.ok(text('g203-compact-dock').includes("dock.id='g203-native-dock'"), 'V9.216 dock id moved');
// Run the shipped bytes in node:vm against a minimal DOM: the inset arithmetic and the class it sets.
{
  const {default: vm} = await import('node:vm');
  const cls = new Set(), props = {}, appended = [];
  let dockRect = null, observers = [];
  const ROOT = {classList: {add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c)},
    style: {setProperty: (k, v) => { props[k] = v; }, removeProperty: k => { delete props[k]; }}, appendChild: n => appended.push(n)};
  const dockEl = {isConnected: true, getBoundingClientRect: () => dockRect};
  const W = {innerHeight: 844, requestAnimationFrame: f => { f(); return 0; }, addEventListener() {}, setInterval: () => 1, clearInterval() {},
    getComputedStyle: () => ({display: 'grid', visibility: 'visible'}),
    MutationObserver: class { constructor(f) { observers.push(f); } observe() {} }, ResizeObserver: class { observe() {} }};
  const D = {documentElement: ROOT, head: ROOT, createElement: () => ({}), getElementById: id => (id === 'g203-native-dock' && dockRect ? dockEl : null)};
  W.window = W; W.document = D;
  vm.runInNewContext(sadSrc, Object.assign(W, {window: W, document: D}), {filename: 'sheet-above-dock.js'});
  const st = W.__GRIDATLAS_MODULES__.sheetAboveDock;
  assert.equal(st.generation, G); assert.equal(st.dock, 'WAITING'); assert.ok(!cls.has('ga-sheet-above-dock'), 'no dock, no change');
  assert.equal(appended.length, 1);
  dockRect = {top: 772, bottom: 836, width: 284, height: 64};               // measured at 390x844
  observers[0]();
  assert.equal(st.dock, 'SHOWN'); assert.equal(st.inset, 844 - 772 + 6); assert.equal(props['--ga-dock-inset'], '78px'); assert.ok(cls.has('ga-sheet-above-dock'));
  assert.ok(st.inset >= 844 - 781, 'the minimised bar (781-835) is lifted clear of the dock top (772)');
  dockRect = {top: 100, bottom: 164, width: 284, height: 64};               // a dock not at the bottom: nothing to clear
  observers[0]();
  assert.equal(st.inset, 0); assert.ok(!cls.has('ga-sheet-above-dock')); assert.equal(props['--ga-dock-inset'], undefined);
  assert.equal(st.insetFor({top: 0, bottom: 0, width: 0, height: 0}, 844), 0, 'a hidden dock reserves nothing');
}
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
} else if (live.generation === '202612082107') {
  // Owner-authorised successor: preserve the exact historical proof, then prove
  // the one allowed replacement and every carried cartridge against its predecessor.
  const predecessor = json('atlas/manifests/202612062355-composition.json');
  assert.equal(live.previous_generation, '202612062355');
  assert.equal(predecessor.promoted_from_preview, './v/' + G + '/current.json');
  assert.deepEqual(predecessor.cartridge_order, pin.cartridge_order);
  for (const c of pin.cartridges) {
    const p = predecessor.cartridges.find(x => x.id === c.id);
    assert.equal(p.sha256, c.sha256, c.id);
    assert.equal(resolve('atlas', p.path), resolve(base, c.path), c.id);
    if (c.id !== 'satnav-field-compass') assert.deepEqual(live.cartridges.find(x => x.id === c.id), p, c.id);
  }
  assert.deepEqual(live.cartridge_order, predecessor.cartridge_order);
  const successor = live.cartridges.find(c => c.id === 'satnav-field-compass');
  assert.equal(successor.generation, '202612082107');
  assert.equal(hash(read(resolve('atlas', successor.path))), successor.sha256);
  assert.equal(successor.sha256, '6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');
  assert.equal(read('atlas/current.json').toString(), deriveCurrent(read('atlas/manifests/202612082107-composition.json').toString()));
} else if (live.generation === '202612082246') {
  const original = json('atlas/manifests/202612062355-composition.json');
  const prior = json('atlas/manifests/202612082107-composition.json');
  assert.equal(live.previous_generation,'202612082107');assert.equal(prior.previous_generation,'202612062355');
  assert.equal(original.promoted_from_preview,'./v/'+G+'/current.json');
  assert.deepEqual(live.cartridge_order,pin.cartridge_order);
  for(const c of pin.cartridges){const o=original.cartridges.find(x=>x.id===c.id);assert.equal(o.sha256,c.sha256,c.id);assert.equal(resolve('atlas',o.path),resolve(base,c.path),c.id);if(c.id!=='satnav-field-compass'){assert.deepEqual(prior.cartridges.find(x=>x.id===c.id),o,c.id);assert.deepEqual(live.cartridges.find(x=>x.id===c.id),o,c.id);}}
  const p=prior.cartridges.find(x=>x.id==='satnav-field-compass');assert.equal(p.sha256,'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');assert.equal(hash(read(resolve('atlas',p.path))),p.sha256);
  const n=live.cartridges.find(x=>x.id==='satnav-field-compass');assert.equal(n.generation,'202612082246');assert.equal(n.sha256,'dffacb87e709d737fff84757be0d0f0297dc6789b1023a3353ad5d1c8f76f7f4');assert.equal(hash(read(resolve('atlas',n.path))),n.sha256);
  assert.equal(read('atlas/current.json').toString(),deriveCurrent(read('atlas/manifests/202612082246-composition.json').toString()));
} else if (live.generation === '202612120208') {
  // This exact successor can replace three instrument cartridges only.
  const prior = json('atlas/manifests/202612082107-composition.json');
  const candidate = read('atlas/manifests/202612120208-composition.json').toString();
  const changed = {
  "satnav-waypoint-map": "95c9f69e838de0add1874040796179c9d0ab27cb8bb77190e9637c765b09f80a",
  "satnav-field-compass": "ca93707ffc4d7e96ddbf41540153c2bd85fb0b4e63351946048f6d0a366a2957",
  "satnav-start-walk": "cb9b04dcda4f5a135ce73eefd7fef45fe59c5a4191318f7b4092381fddfb4dcd"
};
  assert.equal(live.previous_generation, prior.generation);
  assert.equal(read('atlas/current.json').toString(), deriveCurrent(candidate));
  assert.deepEqual(live.cartridge_order, prior.cartridge_order);
  assert.deepEqual(live.shell, prior.shell);
  for (const before of prior.cartridges) {
    const current = live.cartridges.find(x => x.id === before.id);
    if (!Object.hasOwn(changed, before.id)) assert.deepEqual(current, before, before.id);
    else {
      assert.equal(current.generation, live.generation, before.id);
      assert.equal(current.sha256, changed[before.id], before.id);
      assert.equal(current.path, './modules/' + live.generation + '-' + before.id + '.js');
    }
    const bytes = read(resolve('atlas', current.path));
    assert.equal(hash(bytes), current.sha256, current.id);
    assert.equal(bytes.length, current.bytes, current.id);
  }
  for (const p of prior.runtime_dependency_pins)
    assert.deepEqual(live.runtime_dependency_pins.find(x => x.path === p.path), p);
  for (const p of live.runtime_dependency_pins) {
    const bytes = read(p.path);
    assert.equal(hash(bytes), p.sha256, p.path);
    assert.equal(bytes.length, p.bytes, p.path);
  }
} else if (live.generation !== PRED) {
  // Promoted as its own generation (as #172 did): the live pointer composes exactly these files.
  assert.equal(live.promoted_from_preview, './v/' + G + '/current.json', 'live is ' + live.generation + ', promoted from this preview');
  assert.deepEqual(live.cartridge_order, pin.cartridge_order);
  for (const c of pin.cartridges) { const l = live.cartridges.find(x => x.id === c.id); assert.equal(l.sha256, c.sha256, c.id); assert.equal(resolve('atlas', l.path), resolve(base, c.path), c.id); }
} else {
  assert.ok(existsSync('atlas/manifests/' + PRED + '-composition.json'));
}
const t = spawnSync(process.execPath, ['--test', 'tools/custom-domain/base-path.test.mjs'], {encoding: 'utf8'});
assert.equal(t.status, 0, t.stdout + t.stderr);
const pass = /# pass (\d+)/.exec(t.stdout)?.[1];
const h = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tools/drone-view-handoff/handoff.test.mjs'], {encoding: 'utf8'});
assert.equal(h.status, 0, h.stdout + h.stderr);
const dpass = /^# pass (\d+)$/m.exec(h.stdout)?.[1];
console.log('Preview ' + G + ': ' + pin.cartridges.length + ' cartridges hash-verified (19 from ' + SRC + ', base-path from ' + BP + ', drone-view-handoff from ' + DV + ', sheet-above-dock cut here); ' +
  pin.runtime_dependency_pins.length + ' runtime pins; base-path suite ' + pass + ' pass; hand-off suite ' + dpass + ' pass; ' + (promoted ? 'live generation ' + G + '.' : live.generation === PRED ? 'production ' + PRED + ' unchanged.' : 'carried by live ' + live.generation + '.'));
