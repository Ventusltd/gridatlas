// Unit tests for the development preview cartridge atlas/modules/202612061920-drone-view-handoff.js.
// The shipped bytes run in node:vm on a small stand-in page: no browser, no network.
//
//   node --test tools/drone-view-handoff/handoff.test.mjs
//
// What is proved here:
//   the address   byte-equal to the navigate contract's handoffUrl('pilot', { lat, lon, zoom, node }): against the
//                 form written out below, and against the real function when a cosmic checkout is at hand
//                 (COSMIC_GRIDNAV_CORE=<path to tools/explore/theme/gridnav-core.js>; nothing is copied from it).
//   the place     a card's link names the card's own point; the View item names the centre of the map.
//   honesty       unknown is left out, never zero; the REPD reference only when this page's address names it and
//                 the card prints it or stands on the point that address gives; nothing else about the page, the
//                 reader or the device.
//   manners       one control per card: "3D" in the card's own bar when it has one (a card minimised to its bar
//                 still shows it), else one line in the card; put right once when a card is written again or is
//                 given its bar later; one View item; no unload listener, no storage, no request; another
//                 cartridge's card never fails because of this one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = path.join(ROOT, 'atlas', 'modules', '202612061920-drone-view-handoff.js');
const SOURCE = fs.readFileSync(FILE, 'utf8');
const DRONE_VIEW = 'https://code.globalgrid2050.com/explore-code/pilot/';
const CLEVE_HILL = { lat: 51.338767, lon: 0.913885 };   // REPD 6502, data/repd_browser_registry_202611132345.json

/* ------------------------------------------------------------------ a stand-in page: only what the cartridge touches */
class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.listeners = {}; this.parentNode = null; this._text = ''; this.style = {}; this.isConnected = true; }
  appendChild(kid) { kid.parentNode = this; this.kids.push(kid); this._changed(); return kid; }
  insertBefore(kid, ref) { kid.parentNode = this; const i = ref ? this.kids.indexOf(ref) : -1; if (i < 0) this.kids.push(kid); else this.kids.splice(i, 0, kid); this._changed(); return kid; }
  removeChild(kid) { const i = this.kids.indexOf(kid); if (i >= 0) { this.kids.splice(i, 1); kid.parentNode = null; this._changed(); } return kid; }
  clear() { this.kids = []; this._text = ''; this._changed(); }
  _changed() { for (const fn of (this.observers || [])) fn(); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  fire(type) { const event = { type, stopped: false, stopPropagation() { this.stopped = true; } }; (this.listeners[type] || []).forEach(fn => fn(event)); return event; }
  get textContent() { return this._text + this.kids.map(k => k.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.kids = []; }
  get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = String(v); }
  walk(fn) { for (const k of this.kids) { if (fn(k)) return k; const hit = k.walk(fn); if (hit) return hit; } return null; }
  all(fn, out = []) { for (const k of this.kids) { if (fn(k)) out.push(k); k.all(fn, out); } return out; }
  querySelector(sel) { return this.walk(matcher(sel)); }
  querySelectorAll(sel) { return this.all(matcher(sel)); }
}
function matcher(sel) {
  let m;
  if ((m = /^\.([\w-]+)$/.exec(sel))) return el => el.className.split(' ').includes(m[1]);
  if ((m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel))) return el => el.attrs[m[1]] === m[2];
  throw new Error('stand-in querySelector does not know ' + sel);
}

function page({ search = '', menu = true, library = true, map = { lat: 53.5755438, lng: -1.0894264, zoom: 14.237 } } = {}) {
  const body = new El('body'), timers = [], listened = [], observers = [];
  const byId = id => body.walk(el => el.id === id);
  let view = null, bar = null, title = null;
  if (menu) {
    bar = body.appendChild(new El('nav')); bar.setAttribute('id', 'gridatlas-menu-bar');
    ['File', 'Edit', 'View', 'Scope', 'Grid', 'About'].forEach((name, i) => {
      const holder = bar.appendChild(new El('div')); holder.className = 'gm-menu';
      const t = holder.appendChild(new El('button')); t.className = 'gm-title'; t.textContent = name; t.setAttribute('aria-controls', 'gridatlas-menu-bar-panel-' + i);
      const p = holder.appendChild(new El('div')); p.className = 'gm-panel'; p.setAttribute('id', 'gridatlas-menu-bar-panel-' + i);
      if (name === 'View') { view = p; title = t; }
    });
  }
  const document = { getElementById: byId, createElement: tag => new El(tag) };
  const theMap = map && { state: { ...map }, getCenter() { return { lat: this.state.lat, lng: this.state.lng }; }, getZoom() { return this.state.zoom; }, getContainer: () => ({ clientWidth: 390 }) };
  // maplibre-gl's Popup, as far as a cartridge uses it: setLngLat, setHTML, addTo, getElement, getLngLat
  class Popup {
    setLngLat(at) { this.at = Array.isArray(at) ? { lng: at[0], lat: at[1] } : at; return this; }
    setHTML(text) {
      if (!this.content) { this.content = new El('div'); this.content.className = 'maplibregl-popup-content'; } else this.content.clear();
      const b = this.content.appendChild(new El('div')); b.textContent = text; this.content.appendChild(new El('button')).className = 'maplibregl-popup-close-button';
      return this;
    }
    addTo(target) { this.map = target; this.box = new El('div'); this.box.className = 'maplibregl-popup'; if (this.content) this.box.appendChild(this.content); body.appendChild(this.box); return this; }
    getElement() { return this.box; }
    getLngLat() { return this.at; }
  }
  const window = {
    __GRIDATLAS_V9_MAP__: theMap, location: { search }, innerWidth: 390, innerHeight: 844,
    setInterval(fn) { timers.push(fn); return timers.length; }, clearInterval(id) { timers[id - 1] = null; },
    addEventListener(type) { listened.push(type); }
  };
  if (library) window.maplibregl = { Popup };
  class MutationObserver { constructor(fn) { this.fn = fn; observers.push(this); } observe(el) { (el.observers = el.observers || []).push(() => this.fn([])); } }
  const context = { window, document, URLSearchParams, MutationObserver, WeakSet, console };
  const load = () => vm.runInNewContext(SOURCE, context, { filename: FILE });
  load();
  return { window, document, body, view, title, timers, listened, observers, Popup, map: theMap, load, api: () => window.__GRIDATLAS_MODULES__.droneViewHandoff,
    tick(n = 1) { for (let i = 0; i < n; i++) timers.slice().forEach(fn => fn && fn()); },
    lines: el => el.querySelectorAll('[data-gm-drone-view="card"]') };
}

// The bar the live composition gives a card (atlas/modules/202611222130-sld-without-layout.js addCardBar):
// grip, title, spacer, minimise, close, inserted as the first child of the card.
function giveBar(card) {
  const bar = new El('div'); bar.className = 'gridatlas-card-bar';
  for (const [tag, cls] of [['span', 'grip'], ['span', 'label'], ['span', 'spacer'], ['button', 'min'], ['button', 'close']]) bar.appendChild(new El(tag)).className = cls;
  card.content.insertBefore(bar, card.content.kids[0] || null);
  return bar;
}

/* ------------------------------------------------------------------ the contract's link, written out independently */
function contractLink({ lat, lon, zoom, node }) {
  const r = (v, places) => { const k = 10 ** places; return Math.round(v * k) / k; };
  let q = `latitude=${r(lat, 6)}&longitude=${r(lon, 6)}`;
  if (zoom !== undefined && zoom !== null) q += `&zoom=${r(Math.min(18, Math.max(3, zoom)), 2)}`;
  if (node) q += `&node=${encodeURIComponent(node)}`;
  return `${DRONE_VIEW}?${q}&source_app=gridatlas`;
}
const STATES = [
  { ...CLEVE_HILL, zoom: 13 }, { ...CLEVE_HILL, zoom: 13.3712, node: 'repd:6502' }, { lat: 53.5755438, lon: -1.0894264, zoom: 14.237 },
  { lat: 57.4999996, lon: -4.2, zoom: 2.2 }, { lat: 50.1, lon: 0.0000004, zoom: 22 }, { lat: 60.15, lon: -1.15, zoom: 9.005 }, { lat: 51.5, lon: -0.12 },
  { lat: 54, lon: -2, zoom: 5 }, { lat: 51.5074, lon: -0.1278, zoom: 17.999, node: 'sub:iron-acton-400' }
];

test('the address is the navigate contract\'s hand-off link, byte for byte', () => {
  const { api } = page();
  for (const s of STATES) assert.equal(api().droneViewUrl(s), contractLink(s), JSON.stringify(s));
  assert.equal(api().droneViewUrl({ ...CLEVE_HILL, zoom: 13.3712, node: 'repd:6502' }),
    'https://code.globalgrid2050.com/explore-code/pilot/?latitude=51.338767&longitude=0.913885&zoom=13.37&node=repd%3A6502&source_app=gridatlas');
});

test('against the real handoffUrl of the contract core, when a cosmic checkout is at hand', t => {
  const core = process.env.COSMIC_GRIDNAV_CORE || '/home/claude/cosmic/tools/explore/theme/gridnav-core.js';
  if (!fs.existsSync(core)) { t.skip('no cosmic checkout here (set COSMIC_GRIDNAV_CORE); the written-out form above stands'); return; }
  const GRIDNAV = createRequire(import.meta.url)(core);
  assert.equal(GRIDNAV.version, '1.0.0');
  const { api } = page();
  for (const s of STATES) assert.equal(api().droneViewUrl(s), GRIDNAV.handoffUrl('pilot', s), JSON.stringify(s));
  for (const s of STATES) {   // and it reads back to the same place within 1 m, with no failures
    const d = GRIDNAV.decodeParams(new URL(api().droneViewUrl(s)).search);
    assert.deepEqual(d.failures, []);
    assert.ok(GRIDNAV.haversineKm({ lat: s.lat, lon: s.lon }, { lat: d.lat, lon: d.lon }) * 1000 < 1);
  }
});

test('unknown is left out, never written as zero', () => {
  const { api } = page();
  const url = api().droneViewUrl;
  assert.equal(url(null), ''); assert.equal(url({}), '');
  assert.equal(url({ lat: null, lon: -1.5, zoom: 12 }), '');            // Number(null) is 0: a missing latitude is not the equator
  assert.equal(url({ lat: 51.5, lon: undefined, zoom: 12 }), '');
  assert.equal(url({ lat: '', lon: '', zoom: 12 }), '');
  assert.equal(url({ lat: 0, lon: 0, zoom: 12 }), '');                  // nowhere
  assert.equal(url({ lat: 86, lon: 1, zoom: 12 }), '');                 // beyond what Drone View reads
  assert.equal(url({ lat: 51.5, lon: -0.12, zoom: null }), DRONE_VIEW + '?latitude=51.5&longitude=-0.12&source_app=gridatlas');
  assert.equal(url({ lat: 51.5, lon: -0.12, zoom: NaN, node: 'not a node' }), DRONE_VIEW + '?latitude=51.5&longitude=-0.12&source_app=gridatlas');
  assert.equal(url({ lat: 51.5, lon: 359.88, zoom: 12 }), DRONE_VIEW + '?latitude=51.5&longitude=-0.12&zoom=12&source_app=gridatlas');   // a map panned once round the world
  for (const s of [{ lat: 51.5, lon: -0.12, zoom: null }, { lat: 51.5, lon: -0.12, zoom: undefined, node: null }]) assert.doesNotMatch(url(s), /=0(&|$)|NaN|null|undefined/);
  // a longitude that really is nought (the Greenwich meridian) is a value, not an unknown; it is never "minus nought"
  assert.equal(url({ lat: 51.4779, lon: -0.0000001, zoom: 12 }), DRONE_VIEW + '?latitude=51.4779&longitude=0&zoom=12&source_app=gridatlas');
});

test('every map card gets one line, for the card\'s own point', () => {
  const p = page();
  const state0 = p.api().state();
  assert.equal(state0.cards, 'WATCHING'); assert.equal(state0.view_menu, 'MOUNTED');
  const card = new p.Popup().setLngLat([0.913885, 51.338767]).setHTML('Cleve Hill Solar Project · REPD 6502 · operational').addTo(p.map);
  const lines = p.lines(card.box);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].tag, 'a'); assert.equal(lines[0].textContent, 'Open in Drone View (3D)');
  assert.equal(lines[0].parentNode, card.content);                      // a direct child of the card body: a minimised card hides it
  assert.equal(lines[0].getAttribute('target'), null);                  // same tab: Back returns to this map
  assert.match(lines[0].getAttribute('style'), /min-height:44px/);
  // the card's point and this map's zoom; no REPD reference, because this page's address names none
  assert.equal(lines[0].getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 14.237 }));
  // the map is somewhere else: the card still names its own point, at the map's zoom when the link is used
  p.map.state = { lat: 55, lng: -3, zoom: 9.5 };
  lines[0].fire('pointerdown');
  assert.equal(lines[0].getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 9.5 }));
  assert.equal(lines[0].fire('click').stopped, true);                   // a tap on the link is not a tap on the map under it
  // a second card, a substation: its own point
  const sub = new p.Popup().setLngLat({ lng: -1.0894264, lat: 53.5755438 }).setHTML('Thorpe Marsh Substation · 400 kV').addTo(p.map);
  assert.equal(p.lines(sub.box)[0].getAttribute('href'), contractLink({ lat: 53.5755438, lon: -1.0894264, zoom: 9.5 }));
  assert.equal(p.lines(card.box).length, 1); assert.equal(p.api().state().cards_dressed, 2);
});

test('a card written again keeps exactly one line; the wrap is installed once; a failing card is not ours to break', () => {
  const p = page();
  const card = new p.Popup().setLngLat([0.913885, 51.338767]).setHTML('first').addTo(p.map);
  assert.equal(p.lines(card.box).length, 1);
  card.setHTML('second, as the register resolves');                    // maplibre clears the body and writes it again
  assert.equal(p.lines(card.box).length, 1);
  assert.equal(p.lines(card.box)[0].getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 14.237 }));
  card.setHTML('third'); card.setHTML('fourth');
  assert.equal(p.lines(card.box).length, 1);
  const wrapped = p.window.maplibregl.Popup.prototype.addTo, first = p.api();
  p.window.__GRIDATLAS_MODULES__ = {}; p.load();                        // a second copy of the cartridge in the same page
  assert.equal(p.window.maplibregl.Popup.prototype.addTo, wrapped);
  assert.equal(p.view.querySelectorAll('[data-gm-drone-view="view"]').length, 1);
  const again = new p.Popup().setLngLat([0.9, 51.3]).setHTML('x').addTo(p.map);
  assert.equal(p.lines(again.box).length, 1);
  // a popup with no body yet, and one whose element throws: addTo still returns the popup
  const empty = new p.Popup().setLngLat([0.9, 51.3]);
  assert.equal(empty.addTo(p.map), empty);
  const odd = new p.Popup().setLngLat([0.9, 51.3]).setHTML('x'); odd.getElement = () => { throw new Error('not ours'); };
  assert.equal(odd.addTo(p.map), odd);
  assert.deepEqual(Array.from(first.state().errors), ['not ours']);   // noted, not thrown
});

test('a card with a bar carries the control in the bar, so a card minimised to its bar still shows it', () => {
  const p = page();
  const card = new p.Popup().setLngLat([0.913885, 51.338767]).setHTML('Cleve Hill Solar Park Substation').addTo(p.map);
  assert.equal(p.lines(card.box).length, 1); assert.equal(p.lines(card.box)[0].parentNode, card.content);   // no bar yet: one line in the card
  const bar = giveBar(card);                                            // the live composition adds the bar after the card opens
  let controls = p.lines(card.box);
  assert.equal(controls.length, 1);                                     // still one control, and it moved to the bar
  const link = controls[0];
  assert.equal(link.parentNode, bar);
  assert.deepEqual(bar.kids.map(k => k.className || k.getAttribute('data-gm-drone-view')), ['grip', 'label', 'spacer', 'card', 'min', 'close']);
  assert.equal(link.tag, 'a'); assert.equal(link.textContent, '3D');
  assert.equal(link.getAttribute('aria-label'), 'Open in Drone View (3D)'); assert.equal(link.getAttribute('role'), 'button');   // its name says what happens
  assert.match(link.getAttribute('style'), /min-width:44px;height:44px/); assert.equal(link.getAttribute('target'), null);
  assert.equal(link.getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 14.237 }));
  assert.equal(link.fire('pointerdown').stopped, true);                 // a touch on it does not start a drag of the card
  p.map.state = { lat: 55, lng: -3, zoom: 9.5 }; link.fire('touchstart');
  assert.equal(link.getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 9.5 }));
  // written again: the body is cleared, bar and all; the line comes back, and moves to the new bar when it arrives
  card.setHTML('Cleve Hill Solar Park Substation, measured');
  assert.equal(p.lines(card.box).length, 1); assert.equal(p.lines(card.box)[0].parentNode, card.content);
  const bar2 = giveBar(card);
  assert.equal(p.lines(card.box).length, 1); assert.equal(p.lines(card.box)[0].parentNode, bar2); assert.equal(p.lines(card.box)[0].textContent, '3D');
  card.content.appendChild(new El('div')).textContent = 'a block another cartridge adds later';
  assert.equal(p.lines(card.box).length, 1); assert.equal(p.lines(card.box)[0].parentNode, bar2);
  // a card that has its bar before it is shown: the bar's control at once, no line in the body
  const ready = new p.Popup().setLngLat({ lng: -1.0894264, lat: 53.5755438 }).setHTML('Thorpe Marsh Substation'); const bar3 = giveBar(ready); ready.addTo(p.map);
  assert.equal(p.lines(ready.box).length, 1); assert.equal(p.lines(ready.box)[0].parentNode, bar3);
  // a bar with no minimise control: the control goes last
  const odd = new p.Popup().setLngLat([0.9, 51.3]).setHTML('x'); const bar4 = new El('div'); bar4.className = 'gridatlas-card-bar'; odd.content.insertBefore(bar4, odd.content.kids[0]); odd.addTo(p.map);
  assert.equal(p.lines(odd.box).length, 1); assert.equal(bar4.kids[bar4.kids.length - 1], p.lines(odd.box)[0]);
  assert.deepEqual(Array.from(p.api().state().errors), []);
  assert.equal(p.api().labels.bar, '3D'); assert.equal(p.api().labels.card, 'Open in Drone View (3D)');
});

test('the REPD reference goes out only when this page names it and the card prints it or stands on its point', () => {
  const p = page({ search: '?repd_ref=6502&latitude=51.338767&longitude=0.913885&zoom=12&technology=solar&project=Someone%27s%20words' });
  const project = new p.Popup().setLngLat([0.913885, 51.338767]).setHTML('Cleve Hill Solar Project · REPD 6502 · checking the active-register snapshot').addTo(p.map);
  const href = p.lines(project.box)[0].getAttribute('href');
  assert.equal(href, contractLink({ ...CLEVE_HILL, zoom: 14.237, node: 'repd:6502' }));
  assert.doesNotMatch(href, /Someone|words|technology|project=|solar/);   // nothing else of this page's address is carried
  const other = new p.Popup().setLngLat([0.9404896, 51.3381981]).setHTML('Cleve Hill 400kV Substation · REPD 65021 nearby · 6502 m').addTo(p.map);
  assert.equal(p.lines(other.box)[0].getAttribute('href'), contractLink({ lat: 51.3381981, lon: 0.9404896, zoom: 14.237 }));   // another card: no reference claimed
  // a card that does not print the reference but stands on the very point this page's address gives for it (to 5 decimals)
  const silent = new p.Popup().setLngLat([0.9138851, 51.3387669]).setHTML('Cleve Hill Solar Project · Solar Photovoltaics · 373 MW').addTo(p.map);
  assert.equal(p.lines(silent.box)[0].getAttribute('href'), contractLink({ lat: 51.3387669, lon: 0.9138851, zoom: 14.237, node: 'repd:6502' }));
  const near = new p.Popup().setLngLat([0.913885, 51.339037]).setHTML('Something 30 m to the north').addTo(p.map);
  assert.doesNotMatch(p.lines(near.box)[0].getAttribute('href'), /node=/);
  // an address with the reference and no point: only a card that prints the reference carries it
  const bare = page({ search: '?repd_ref=6502' });
  const there = new bare.Popup().setLngLat([0.913885, 51.338767]).setHTML('Cleve Hill Solar Project').addTo(bare.map);
  assert.doesNotMatch(bare.lines(there.box)[0].getAttribute('href'), /node=/);
  for (const search of ['?repd_ref=6502&latitude=&longitude=', '?repd_ref=6502&latitude=0&longitude=0']) {   // an empty point is no point, and 0, 0 is nowhere
    const nought = page({ search });
    const origin = new nought.Popup().setLngLat([0.000004, 0.000004]).setHTML('x').addTo(nought.map);        // rounds to 0, 0 at 5 decimals
    assert.equal(nought.lines(origin.box)[0].getAttribute('href'), contractLink({ lat: 0.000004, lon: 0.000004, zoom: 14.237 }));
  }
  const bad = page({ search: '?repd_ref=65%2002%3Cb%3E' });
  const card = new bad.Popup().setLngLat([0.913885, 51.338767]).setHTML('REPD 65 02<b>').addTo(bad.map);
  assert.doesNotMatch(bad.lines(card.box)[0].getAttribute('href'), /node=/);
});

test('the View menu gets one item for the centre of the map, worked out when it is used', () => {
  const p = page();
  const items = p.view.querySelectorAll('[data-gm-drone-view="view"]');
  assert.equal(items.length, 1);
  const item = items[0];
  assert.equal(item.id, 'gridatlas-drone-view-handoff'); assert.equal(item.textContent, 'Open this view in Drone View (3D)');
  assert.equal(item.getAttribute('role'), 'button'); assert.equal(item.getAttribute('target'), null);
  assert.equal(item.getAttribute('href'), contractLink({ lat: 53.5755438, lon: -1.0894264, zoom: 14.237 }));
  p.map.state = { lat: 51.338767, lng: 0.913885, zoom: 12.5 };
  p.title.fire('click');                                                // the menu opens
  assert.equal(item.getAttribute('href'), contractLink({ ...CLEVE_HILL, zoom: 12.5 }));
  p.map.state = { lat: 51.5, lng: -0.12, zoom: 16 };
  item.fire('touchstart');
  assert.equal(item.getAttribute('href'), contractLink({ lat: 51.5, lon: -0.12, zoom: 16 }));
  assert.equal(p.timers.length, 0);                                     // everything was there: no timer left running
});

test('a map that is not ready names no place; a late menu and a late library are picked up; then it stops', () => {
  const late = page({ menu: false, library: false, map: null });
  assert.equal(late.api().state().view_menu, 'WAITING_FOR_VIEW_MENU'); assert.equal(late.api().state().cards, 'WAITING_FOR_MAP_LIBRARY');
  assert.equal(late.timers.filter(Boolean).length, 1);
  late.window.maplibregl = { Popup: late.Popup };
  const bar = late.body.appendChild(new El('nav')); bar.setAttribute('id', 'gridatlas-menu-bar');
  const t = bar.appendChild(new El('button')); t.className = 'gm-title'; t.textContent = ' VIEW '; t.setAttribute('aria-controls', 'panel-view');
  const panel = bar.appendChild(new El('div')); panel.setAttribute('id', 'panel-view');
  late.tick();
  assert.equal(late.api().state().view_menu, 'MOUNTED'); assert.equal(late.api().state().cards, 'WATCHING');
  assert.equal(late.timers.filter(Boolean).length, 0);
  const item = panel.querySelector('[data-gm-drone-view="view"]');
  assert.equal(item.getAttribute('href'), null);                        // no map yet: no address, and it says so
  assert.equal(item.getAttribute('aria-disabled'), 'true'); assert.match(item.getAttribute('title'), /not ready/);
  const card = new late.Popup().setLngLat([0.913885, 51.338767]).setHTML('x').addTo(null);
  assert.equal(late.lines(card.box)[0].getAttribute('href'), DRONE_VIEW + '?latitude=51.338767&longitude=0.913885&source_app=gridatlas');   // the point is known, the zoom is not: left out
  const never = page({ menu: false, library: false });
  never.tick(239); assert.equal(never.timers.filter(Boolean).length, 1);
  never.tick(1);
  assert.equal(never.timers.filter(Boolean).length, 0);
  assert.equal(never.api().state().view_menu, 'NO_VIEW_MENU'); assert.equal(never.api().state().cards, 'NO_MAP_LIBRARY');
});

test('it keeps to itself: no unload listener, no storage, no request, no promotion', () => {
  const p = page();
  assert.deepEqual(p.listened, []);                                     // nothing on window: the browser may keep this page for an instant Back
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');   // comments out; the // of an address stays
  for (const banned of ['unload', 'localStorage', 'sessionStorage', 'indexedDB', 'cookie', 'fetch(', 'XMLHttpRequest', 'sendBeacon', 'navigator.', 'geolocation',
    'pushState', 'replaceState', 'window.open', 'location.assign', 'location.replace', 'innerHTML', 'eval(', 'import(']) {
    assert.ok(!code.includes(banned), 'the cartridge uses ' + banned);
  }
  assert.equal((code.match(/https?:\/\/[^'"\s]+/g) || []).join(' '), DRONE_VIEW);   // the one address it knows
  assert.equal(p.api().schema, 'gridatlas.drone-view-handoff.v1'); assert.equal(p.api().generation, '202612061920');
  assert.ok(Object.isFrozen(p.api()));
  assert.ok(Buffer.byteLength(SOURCE) < 16000, 'the cartridge stays small');
});
