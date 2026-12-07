import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
// Integrity proof for the drone-view-handoff development preview (generation 202612061920).
// The preview is the V9.197 composition (202611222343, read from its own pinned copy, so this proof does not
// depend on where the live pointer stands later) plus one additive module after vicinity-controls-rescue.
// It also pins the lines of the composed cartridges that the hand-off stands on, both ways:
//   out of GridAtlas: the View menu and the card body this module joins;
//   into GridAtlas:   the deep-link reader Drone View's link is written for (latitude, longitude, a zoom from 3 to 18
//                     framed for a 393 px wide screen, the card label, repd_ref).
const gen = '202612061920', base = 'atlas/v/' + gen, ADDED = 'drone-view-handoff', PARENT = '202611222343';
const read = p => readFileSync(p), json = p => JSON.parse(read(p));
const lf = b => Buffer.from(b.toString('binary').replace(/\r\n/g, '\n'), 'binary');   // the bytes as published
const hash = b => createHash('sha256').update(lf(b)).digest('hex');
const a = json(base + '/current.json'), m = json('atlas/manifests/' + gen + '-composition.json');
const parent = json('atlas/v/' + PARENT + '/current.json'), live = json('atlas/current.json');

assert.equal(a.schema, 'gridatlas.current.v2');
assert.equal(a.generation, gen); assert.equal(m.generation, gen);
assert.equal(a.previous_generation, PARENT); assert.equal(m.parent_generation, PARENT);
assert.equal(m.acceptance, 'UNVERIFIED'); assert.equal(m.candidate_status, 'DEVELOPMENT_ONLY');
assert.equal(parent.generation, PARENT); assert.equal(parent.composition_version, 'v9.197');

// Exactly the V9.197 order with one module at the end.
assert.deepEqual(a.cartridge_order, [...parent.cartridge_order, ADDED]);
assert.deepEqual(a.cartridges.map(c => c.id).sort(), [...a.cartridge_order].sort());
assert.deepEqual(m.cartridge_order, a.cartridge_order);
const added = a.cartridges.find(c => c.id === ADDED);
assert.equal(added.slot, 'after-cartridge'); assert.equal(added.after, parent.cartridge_order.at(-1));
assert.equal(added.after, 'vicinity-controls-rescue'); assert.equal(added.immutable_shell_modified, false);
const files = {};
for (const c of a.cartridges) {
  const file = resolve(base, c.path), d = m.cartridges.find(x => x.id === c.id);
  assert.ok(existsSync(file), 'missing cartridge ' + c.id);
  assert.ok(file.startsWith(resolve('atlas') + '/'), c.id + ' leaves atlas/');
  const raw = read(file);
  assert.equal(hash(raw), c.sha256, c.id);
  assert.ok(d, 'manifest lacks ' + c.id); assert.equal(d.sha256, c.sha256, c.id); assert.equal(resolve('atlas', d.path), file, c.id);
  if (c.id !== ADDED) {
    const p = parent.cartridges.find(x => x.id === c.id);
    assert.equal(p.sha256, c.sha256, 'V9.197 cartridge carried byte for byte: ' + c.id);
    assert.equal(resolve('atlas/v/' + PARENT, p.path), file, 'the same file as V9.197: ' + c.id);
  }
  files[c.id] = raw.toString('utf8');
}
const mine = lf(read(resolve(base, added.path)));
assert.equal(mine.length, added.bytes); assert.ok(added.bytes <= added.byte_budget && added.byte_budget === 16000);
assert.equal(resolve(base, a.shell.index), resolve('atlas/v/' + PARENT, parent.shell.index), 'same immutable shell');
const loader = read(base + '/index.html');
assert.ok(loader.equals(read('tools/scope/payloads/atlas-loader-v2.html')), 'the loader is the registered v2 loader byte for byte');
assert.ok(loader.equals(read('atlas/v/' + PARENT + '/index.html')), 'the loader V9.197 was cut with');

// Production is not this preview. Three states are accepted, and the proof says which one it saw.
let production;
if (live.generation === PARENT) {
  assert.ok(!live.cartridge_order.includes(ADDED));
  production = 'V9.197 production unchanged';
} else if (live.cartridge_order.includes(ADDED)) {
  assert.equal(live.cartridges.find(c => c.id === ADDED).sha256, added.sha256, 'a promotion must carry this module byte for byte');
  production = 'promoted as live generation ' + live.generation;
} else {
  assert.notEqual(live.generation, gen);
  production = 'the live pointer has moved to ' + live.generation + ' since this preview was cut; re-cut on it before any promotion';
}

// The lines this module joins in the composed cartridges (a line that moves makes this proof say so).
const menu = files['substation-intelligence'], sld = files['sld-sandbox'], search = files['uk-gazetteer-flyto'];
for (const line of [
  "var BAR_ID = 'gridatlas-menu-bar';", "var MENUS = ['File', 'Edit', 'View', 'Scope', 'Grid', 'About'];", "title.className = 'gm-title';",
  "title.setAttribute('aria-controls', BAR_ID + '-panel-' + index);", '.gm-panel [role="button"]{',
  '.maplibregl-popup.gridatlas-min .maplibregl-popup-content > *:not(.gridatlas-card-bar){display:none !important}',
  'activePopup = new maplibregl.Popup({ maxWidth: maxWidth || POPUP_MAX_WIDTH })'
]) assert.ok(menu.includes(line), 'substation-intelligence no longer has: ' + line);
assert.ok(search.includes('window.__GRIDATLAS_V9_MAP__ = instance;'), 'the search cartridge no longer publishes the map');
assert.ok(search.includes('locationPopup = new window.maplibregl.Popup('), 'the searched-place card is no longer a map popup');
assert.ok(sld.includes('arrivalFallbackPopup = new gl.Popup('), 'the arrival card is no longer a map popup');
// The card's own bar, where this module puts "3D": its class, its minimise control, and that on a phone a card
// arrives minimised to that bar (which is why the control is there and not in the card's body).
for (const line of [
  "bar.className = 'gridatlas-card-bar';", '+ \'<button type="button" class="min" title="Minimise">&minus;</button>\'',
  'content.insertBefore(bar, content.firstChild);', "if (event.target.closest('button')) return;",
  "if (arriveMinimised) popup.classList.add('gridatlas-min');", 'try { return Boolean(sheetTarget()); } catch (_) { return false; }'
]) assert.ok(sld.includes(line), 'sld-sandbox no longer has: ' + line);
// The deep-link reader that Drone View's link into GridAtlas is written for (cosmic theme/pilot-fuse.js cites these).
for (const line of [
  "const rawLon = q.get('longitude');", "const rawLat = q.get('latitude');", "let name = q.get('project') || 'Deep-linked project';",
  "const rawZoom = q.get('zoom');", '&& requestedZoom >= 3 && requestedZoom <= 18;', '+ Math.log2(Math.max(innerWidth, 320) / 393)));',
  'const arrivalZoom = zoomUsable ? requestedZoom : 12;', 'map.flyTo({ center: [lon, lat], zoom: arrivalZoom,'
]) assert.ok(sld.includes(line), 'sld-sandbox no longer has: ' + line);

// The module itself: its unit suite on the shipped bytes (node:vm, no browser, no network).
const t = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'tools/drone-view-handoff/handoff.test.mjs'], { encoding: 'utf8' });
assert.equal(t.status, 0, t.stdout + t.stderr);
const count = name => Number(new RegExp('^# ' + name + ' (\\d+)$', 'm').exec(t.stdout)?.[1]);
assert.ok(count('pass') >= 9 && count('fail') === 0, t.stdout);

console.log('Drone View hand-off preview ' + gen + ': ' + a.cartridges.length + ' cartridges hash-verified (' + (a.cartridges.length - 1)
  + ' from V9.197, 1 added, ' + added.bytes + ' B); loader v2; unit suite ' + count('pass') + ' pass, ' + count('skipped') + ' skipped; ' + production + '.');
