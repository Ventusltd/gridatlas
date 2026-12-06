// SPDX-License-Identifier: Apache-2.0
// HOMING-46: tests for tools/pilotnav/substation-finder.mjs against the neon engine's own measure code.
// Run from the repository root: node tools/pilotnav/substation-finder.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from './substation-finder.mjs';
import { loadEngineMeasure } from './engine-extract.mjs';
import { initialBearingDeg } from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const E = loadEngineMeasure();

// ---------- the gazetteer's silent geocoder failure, detected from its public state ----------
test('geocoder failure with no results -> a clear message, never a silent "no match"', () => {
  const failures = [{ query: 'old', path: '/places', message: 'x' }, { query: 'Didcot', path: '/places?q=Didcot&limit=8', message: 'postcodes.io 503 for /places?q=Didcot&limit=8' }];
  const note = F.searchFailureNote(failures, 1, 'Didcot');
  assert.match(note, /^Location search failed \(postcodes\.io: postcodes\.io 503/);
  assert.match(note, /not that the place does not exist/);
});
test('network failure on both providers names both', () => {
  const failures = [{ query: 'Didcot', message: 'Failed to fetch' }, { query: 'Didcot', provider: 'Nominatim / OpenStreetMap', message: 'Nominatim 503' }];
  assert.match(F.searchFailureNote(failures, 0, ' Didcot '), /postcodes\.io, Nominatim \/ OpenStreetMap/);
});
test('failure while other lanes answered -> partial note', () => {
  assert.match(F.searchFailureNote([{ query: 'Didcot', message: 'm' }], 0, 'Didcot', { anyResults: true }), /results shown come from the other sources only/);
});
test('no new failure, or a failure of an older query -> null (an honest "no match" stays as GridAtlas says it)', () => {
  assert.equal(F.searchFailureNote([{ query: 'Didcot', message: 'm' }], 1, 'Didcot'), null);
  assert.equal(F.searchFailureNote([{ query: 'Didcot', message: 'm' }], 0, 'Qwxzzyton'), null);
  assert.equal(F.searchFailureNote(undefined, 0, 'x'), null);
});

// ---------- engine parity and nearest list ----------
const SUB = (lon, lat, voltage, name = '', extra = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { voltage, name, ...extra } });
const FEATURES = [
  SUB(-1.25, 51.62, '400000;132000', 'Didcot A'),
  SUB(-1.30, 51.60, '33000;750', 'Depot'),         // 750 V traction token: 33 kV only (engine audit)
  SUB(-1.20, 51.63, undefined, 'Mystery'),          // no voltage -> unknown, kept
  SUB(-1.24, 51.61, '11000', 'Below scope'),        // 11 kV only -> out of the engine's 33 kV scope
  SUB(-1.26, 51.58, '132000', ''),                   // unnamed
];
test('list is built with the engine parsing; voltage-less site kept as unknown; <33 kV dropped', () => {
  const list = F.buildSubstationList(FEATURES, E);
  assert.deepEqual(list.map(s => s.name), ['Didcot A', 'Depot', 'Mystery', '']);
  assert.deepEqual(list[0].kv, [400, 132]);
  assert.deepEqual(list[1].kv, [33]);
  assert.deepEqual(list[2].kv, []);
  assert.equal(F.kvText(list[2].kv), 'unknown');
  assert.equal(F.kvText(list[0].kv), '400 / 132 kV');
});
test('nearest rows are the engine nearestSubstations, bit for bit, plus the pinned bearing', () => {
  const list = F.buildSubstationList(FEATURES, E);
  const at = [-1.2412, 51.6094];
  const engine = E.nearestSubstations(at[0], at[1], list);
  const d = F.describeNearest(E, list, at[1], at[0], initialBearingDeg);
  assert.equal(d.state, 'READY');
  assert.deepEqual(d.rows.map(r => r.km), engine.map(s => s.km));
  assert.deepEqual(d.rows.map(r => r.name), engine.map(s => s.name || 'Unnamed substation'));
  assert.equal(d.rows[0].bearingDeg, initialBearingDeg(at[0], at[1], engine[0].at[0], engine[0].at[1]));
  assert.ok(d.rows.every(r => r.compass));
  assert.ok(d.rows.length <= E.LINK_COUNT);
  assert.ok(d.rows.some(r => r.kvText === 'unknown'));
});
test('ties: equal distances are flagged and kept in the engine order', () => {
  // two sites mirrored east/west of the point at the same latitude are at exactly equal haversine distance
  const list = F.buildSubstationList([SUB(-1.01, 52, '132000', 'West'), SUB(-0.99, 52, '132000', 'East'), SUB(-1, 52.05, '33000', 'North')], E);
  const d = F.describeNearest(E, list, 52, -1, initialBearingDeg);
  assert.equal(d.rows[0].km, d.rows[1].km);
  assert.deepEqual(d.rows.map(r => [r.name, r.tie]), [['West', true], ['East', true], ['North', false]]);
  assert.deepEqual(d.rows.map(r => r.compass), ['W', 'E', 'N']);
});
test('nothing within the engine radius: the nearest beyond is still reported, never "none" or 0', () => {
  const list = F.buildSubstationList([SUB(-3, 55, '132000', 'Far away')], E);
  const d = F.describeNearest(E, list, 51.5, -0.12, initialBearingDeg);
  assert.equal(d.rows.length, 0);
  assert.equal(d.beyond.name, 'Far away');
  assert.ok(d.beyond.km > E.MAX_LINK_KM);
  assert.match(d.message, /No mapped substation within 40 km/);
});
test('no engine or no data -> UNKNOWN "not measured", never 0 km', () => {
  assert.equal(F.describeNearest(null, [], 51, 0).state, 'UNKNOWN');
  assert.match(F.describeNearest(E, [], 51, 0).message, /not measured/);
});

// ---------- by name ----------
test('substation by name: exact before prefix before word match; unnamed never matched; nearer first in a rank', () => {
  const list = F.buildSubstationList([
    SUB(-1, 52, '132000', 'Cottam Grid Substation'), SUB(-0.8, 53.3, '400000', 'Cottam'), SUB(-2, 52, '33000', 'North Cottam Road'),
    SUB(-1.2, 52, '33000', 'Cottam Grid Substation'), SUB(-1, 51, '33000', '')], E);
  const r = F.searchByName(list, 'cottam', { near: [-1.1, 52], measure: E });
  assert.deepEqual(r.map(x => x.name), ['Cottam', 'Cottam Grid Substation', 'Cottam Grid Substation', 'North Cottam Road']);
  assert.ok(r[1].km <= r[2].km); // duplicate names: nearer first
  assert.deepEqual(F.searchByName(list, 'co'), []);
  assert.deepEqual(F.searchByName(list, 'zzzz'), []);
});

// ---------- real data smoke: the shell's own substation file ----------
test('shell substation file: every site parses; a known name is found; Didcot postcode gives 5 rows within 40 km', () => {
  const data = JSON.parse(readFileSync(new URL('../../atlas/releases/202608300453-atlas-v9/data/grid_substations.geojson', import.meta.url), 'utf8'));
  const list = F.buildSubstationList(data.features, E);
  assert.equal(list.length, data.features.length);
  const d = F.describeNearest(E, list, 51.6094, -1.2412, initialBearingDeg);
  assert.equal(d.rows.length, E.LINK_COUNT);
  assert.ok(d.rows.every(r => r.km <= E.MAX_LINK_KM && r.kvText.endsWith('kV')));
  const named = list.find(s => s.name && s.name.length > 6);
  assert.ok(F.searchByName(list, named.name).some(x => x.name === named.name));
});

for (const [name, fn] of tests) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (error) { console.log('FAIL', name, '\n ', error?.message || error); process.exitCode = 1; }
}
console.log(`substation-finder: ${passed}/${tests.length} passed`);
