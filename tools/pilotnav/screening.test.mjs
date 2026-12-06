// SPDX-License-Identifier: Apache-2.0
// node --test tools/pilotnav/screening.test.mjs   (from the repository root)
// PLAN A13 / steps 3.2, 3.3 + the NL-133 round-2 lightning parity contract (1 mm on unrounded distances).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createScreening, flashesNear, vicinityFrom, LAB_OPTIONS, CAPTIONS, DEFAULTS, compass16, ENGINE_PIN
} from './screening.mjs';
import { createLightningContextEngine } from './vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/lightning-click-context.js';
import { distanceKm } from './vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/v9-geodesy.js';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const MM_KM = 1e-6; // 1 mm
const FX = JSON.parse(fs.readFileSync(here('./fixtures/clevehill-lightning.json'), 'utf8'));
const SUBS_PATH = here('../../atlas/releases/202608300453-atlas-v9/data/grid_substations.geojson');
const SUBS = JSON.parse(fs.readFileSync(SUBS_PATH, 'utf8')).features;
const VENDOR = './vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/';

// Blob hashes at ventus-grid-engine@69b4e88 (git show <sha>:<path> | sha256sum).
const PINNED = {
  'engine/lightning-click-context.js': 'a4375943d9fa1cc429ec31667ddaad5987dad1f069871691e591727a8655a229',
  'engine/v9-geodesy.js': 'af9b5a8796b51a1e4368491b98961a197adec539f2fa0f3ed226552a876864bb',
  'engine/v9-nearest-search.js': '28cc8b973f9c294882ceffa9e27c3a2f14062e5263a8f82a08f5a861fb2b43fc',
  'deeplink/contract.js': 'ed436968f622c865b8457a6d99d546fa6a84d8f5e056c78b2761c9e4187e7ad7'
};
const flashAt = (lon, lat, id = 'fixture-flash-1') => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { observation_kind: 'optical_lightning_flash', time_utc: '2026-08-20T14:11:53.013Z' } });

test('vendored engine is byte-identical to ventus-grid-engine@69b4e88 and the fixture reference', () => {
  for (const [p, h] of Object.entries(PINNED)) assert.equal(sha(here(VENDOR + p)), h, p);
  assert.equal(FX.reference_engine.sha256, PINNED['engine/lightning-click-context.js']);
  assert.equal(FX.reference_engine.commit, ENGINE_PIN.split('@')[1]);
});

test('lab options are the GridAtlas lab call (app.mjs:196-204, index.html:76-79)', () => {
  assert.deepEqual({ ...LAB_OPTIONS }, { solarLimit: 30, substationLimit: 6 });
  assert.deepEqual({ ...DEFAULTS }, { radiusKm: 20, minimumKv: 132 });
});

test('pinned inputs: substation dataset and genuine flash identity', () => {
  assert.equal(sha(SUBS_PATH), FX.substation_source.sha256);
  assert.equal(SUBS.length, FX.substation_source.features);
  assert.equal(FX.flash.properties.observation_kind, 'optical_lightning_flash');
  assert.equal(FX.flash.properties.time_utc, '2026-08-20T14:11:53.013Z');
  assert.deepEqual(FX.flash.geometry.coordinates, [0.9396, 51.337803]);
});

test('Cleve Hill acceptance: 16 radius x voltage cases match the reference engine (ordered ids, 1 mm unrounded)', () => {
  const s = createScreening({ substations: SUBS, solarProjects: FX.solar_subset });
  for (const c of FX.cases) {
    const r = s.lightningContext(FX.flash, { radiusKm: c.radiusKm, minimumKv: c.minimumKv });
    assert.equal(r.state, 'READY');
    const tag = `kv>=${c.minimumKv} r=${c.radiusKm}`;
    assert.equal(r.context.substations.length, c.substations.length, tag);
    assert.equal(r.context.substations.length, 6, tag + ': six substations, radius never applied to substations');
    r.context.substations.forEach((a, i) => {
      const b = c.substations[i];
      assert.equal(a.name, b.name, tag); assert.equal(a.source_site_id, b.source_site_id, tag);
      assert.deepEqual(a.voltages_kv, b.voltages_kv, tag); assert.deepEqual(a.location, b.location, tag);
      assert.ok(Math.abs(a.km - b.km) <= MM_KM, `${tag} #${i} ${a.km} vs ${b.km}`);
      assert.ok(Math.max(...a.voltages_kv) >= c.minimumKv, tag);
      assert.equal(a.km.toFixed(2), b.km.toFixed(2), tag + ' displayed value');
    });
    assert.deepEqual(r.context.nearby_solar.map(p => p.repd_ref), c.nearby_solar.map(p => p.repd_ref), tag);
    r.context.nearby_solar.forEach((a, i) => {
      assert.ok(Math.abs(a.km - c.nearby_solar[i].km) <= MM_KM, tag);
      assert.ok(a.km <= c.radiusKm, tag + ' radius limits solar');
      assert.equal(a.gridatlas_project_url, c.nearby_solar[i].gridatlas_project_url, tag);
    });
    assert.ok(r.context.nearby_solar.length <= 30);
    assert.equal(r.context.status, 'GEOGRAPHICAL_CONTEXT_ONLY');
    assert.ok(r.captions.includes(CAPTIONS.lightning) && r.captions.includes(CAPTIONS.distance));
  }
});

test('seam equals a direct engine call bit for bit (no transformation)', () => {
  const direct = createLightningContextEngine({ substations: SUBS, solarProjects: FX.solar_subset })
    .selectFlash(FX.flash, { radiusKm: 20, minimumKv: 132, solarLimit: 30, substationLimit: 6 });
  const seam = createScreening({ substations: SUBS, solarProjects: FX.solar_subset }).lightningContext(FX.flash);
  assert.deepEqual(seam.context, direct);
});

test('bearing is a separate reference calculation (initialBearingDeg), labelled as a Pilot addition', () => {
  const r = createScreening({ substations: SUBS }).lightningContext(FX.flash, { minimumKv: 400 });
  assert.equal(r.bearings.length, r.context.substations.length);
  // Due north / east / south / west references.
  const s = createScreening({ substations: [
    { name: 'N', code: 'n', location: { lon: 0, lat: 1 }, voltages_kv: [132] },
    { name: 'E', code: 'e', location: { lon: 2, lat: 0 }, voltages_kv: [132] }] }).lightningContext(flashAt(0, 0), { minimumKv: 0 });
  assert.equal(s.bearings[0].compass, 'N'); assert.ok(Math.abs(s.bearings[0].bearing_deg) < 1e-9);
  assert.equal(s.bearings[1].compass, 'E'); assert.ok(Math.abs(s.bearings[1].bearing_deg - 90) < 1e-9);
  assert.equal(compass16(359), 'N'); assert.equal(compass16(225), 'SW'); assert.equal(compass16(NaN), null);
  assert.ok(r.captions.includes(CAPTIONS.bearing));
});

test('empty dataset is UNKNOWN, never zero km', () => {
  const r = createScreening({}).lightningContext(flashAt(0.94, 51.34));
  assert.equal(r.state, 'UNKNOWN');
  assert.equal(r.context.substations.length, 0);
});

test('failed source load makes the answer PARTIAL', () => {
  const r = createScreening({ substations: SUBS, issues: ['Solar partition 3 unavailable: HTTP 503'] }).lightningContext(FX.flash);
  assert.equal(r.state, 'PARTIAL'); assert.deepEqual(r.issues, ['Solar partition 3 unavailable: HTTP 503']);
});

test('Polygon and MultiPolygon substations use the mean of the outer ring', () => {
  const ring = [[1, 1], [1.02, 1], [1.02, 1.02], [1, 1.02]];
  const subs = [
    { type: 'Feature', id: 'poly', properties: { name: 'Poly', voltage: '132000' }, geometry: { type: 'Polygon', coordinates: [ring] } },
    { type: 'Feature', id: 'multi', properties: { name: 'Multi', voltage: '400000;132000' }, geometry: { type: 'MultiPolygon', coordinates: [[ring.map(([x, y]) => [x + 0.1, y])]] } },
    { type: 'Feature', id: 'line', properties: { name: 'Line', voltage: '132000' }, geometry: { type: 'LineString', coordinates: ring } }];
  const r = createScreening({ substations: subs }).lightningContext(flashAt(1, 1), { minimumKv: 0 });
  assert.deepEqual(r.context.substations.map(s => s.source_site_id), ['poly', 'multi']);
  assert.deepEqual(r.context.substations[0].location, { lon: 1.01, lat: 1.01 });
  assert.deepEqual(r.context.substations[1].voltages_kv, [400, 132], 'volts normalised to kV, sorted');
  assert.equal(r.context.substations[0].km, distanceKm(1, 1, 1.01, 1.01));
  assert.equal(r.context.search.scanned_geolocated_substations, 2, 'LineString is not located');
});

test('voltage filter: explicit kv trusted, 750 V is not 750 kV, unknown voltage never eligible', () => {
  const subs = [
    { name: 'Traction', code: 't', location: { lon: 0, lat: 0.001 }, voltage: '750' },
    { name: 'Unknown', code: 'u', location: { lon: 0, lat: 0.002 } },
    { name: 'Explicit', code: 'x', location: { lon: 0, lat: 0.003 }, kv: '275' }];
  const s = createScreening({ substations: subs });
  assert.deepEqual(s.lightningContext(flashAt(0, 0), { minimumKv: 0 }).context.substations.map(x => x.source_site_id), ['t', 'x']);
  assert.deepEqual(s.lightningContext(flashAt(0, 0), { minimumKv: 132 }).context.substations.map(x => x.source_site_id), ['x']);
});

test('ties keep source order (stable sort), as the engine does', () => {
  const subs = ['b', 'a', 'c'].map(code => ({ name: code, code, location: { lon: 0, lat: 0.01 }, voltages_kv: [132] }));
  const r = createScreening({ substations: subs }).lightningContext(flashAt(0, 0), { minimumKv: 0 });
  assert.deepEqual(r.context.substations.map(x => x.source_site_id), ['b', 'a', 'c']);
});

test('non-flash input is refused, never answered', () => {
  const s = createScreening({ substations: SUBS });
  assert.throws(() => s.lightningContext({ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: {} }), /optical/i);
  assert.throws(() => s.lightningContext(FX.flash, { radiusKm: 0 }), RangeError);
});

test('flashesNear: missing, off, loading and failed overlay are UNKNOWN (flashes null, never 0)', () => {
  for (const o of [null, { state: { on: false } }, { state: { on: true, res: null } }, { state: { on: true, res: { mode: 'fail', fail: 'HTTP 404', ev: [] } } }]) {
    const r = flashesNear(o, 51.34, 0.94);
    assert.equal(r.state, 'UNKNOWN'); assert.equal(r.flashes, null); assert.equal(r.caption, CAPTIONS.lightning);
  }
});

test('flashesNear: a fixed fixture gives the expected km list by the engine distance', () => {
  const ev = [FX.flash, flashAt(0.95, 51.35, 'b'), flashAt(-3, 52, 'far'),
    { type: 'Feature', geometry: { type: 'Point', coordinates: [0.94, 51.34] }, properties: { n: 5 } }];
  const r = flashesNear({ state: { on: true, period: '12m', res: { mode: 'raw', ev, fl: [], w: { s: 1, e: 2 } } } }, 51.3397411, 0.9387812, { maxKm: 50 });
  assert.equal(r.state, 'PARTIAL', 'an aggregated record is reported, not converted');
  assert.deepEqual(r.flashes.map(f => f.id), [FX.flash.id, 'b']);
  assert.equal(r.flashes[0].km, distanceKm(0.9387812, 51.3397411, 0.9396, 51.337803));
  assert.equal(r.total_within, 2);
  const ok = flashesNear({ state: { on: true, res: { mode: 'raw', ev: [FX.flash], fl: [], w: {} } } }, 51.34, 0.94);
  assert.equal(ok.state, 'READY');
  const none = flashesNear({ state: { on: true, res: { mode: 'raw', ev: [], fl: [], w: {} } } }, 51.34, 0.94);
  assert.equal(none.state, 'READY'); assert.deepEqual(none.flashes, [], 'searched and none: an empty list, with its window');
});

test('vicinityFrom: missing engine is "not measured"; present engine is passed through bit for bit', () => {
  for (const l of [null, {}, { measure: {} }, { measure: { nearestSubstations() {}, distanceKm() {} }, substations: [] }]) {
    const r = vicinityFrom(l, 51.34, 0.94);
    assert.equal(r.state, 'UNKNOWN'); assert.equal(r.nearest, null); assert.equal(r.bands, null); assert.equal(r.caption, CAPTIONS.unknownEngine);
  }
  const subs = [{ at: [0.94, 51.36], kv: [132], name: 'A' }, { at: [0.94, 51.5], kv: [400], name: 'B' }, { at: [2, 52], kv: [33], name: 'C' }];
  const calls = [];
  const link = { generation: '202612020205', substations_loaded: 10, substations: subs, minimum_kv: 33,
    measure: { MIN_KV: 33, distanceKm,
      nearestSubstations(lon, lat, s) { calls.push([lon, lat]); const r = s.map(x => ({ ...x, km: distanceKm(lon, lat, x.at[0], x.at[1]) })).filter(x => x.km <= 40).sort((a, b) => a.km - b.km).slice(0, 5); r.beyondRadiusNearest = null; r.radiusKm = 40; return r; } } };
  const r = vicinityFrom(link, 51.34, 0.94, { engineSha: '08f11b2' });
  assert.deepEqual(calls, [[0.94, 51.34]]);
  assert.equal(r.state, 'READY'); assert.equal(r.nearest.name, 'A');
  assert.equal(r.nearest.km, distanceKm(0.94, 51.34, 0.94, 51.36));
  assert.deepEqual(r.bands, { 2: 0, 5: 1, 10: 1, 25: 2 });
  assert.equal(r.unclassified, 7); assert.match(r.engine, /^neon-engine@08f11b2/);
});

test('radiusKm never limits substations: a 111 km substation is still returned at radius 5 km', () => {
  const r = createScreening({ substations: [{ name: 'Far', code: 'f', location: { lon: 0, lat: 1 }, voltages_kv: [400] }] })
    .lightningContext(flashAt(0, 0), { radiusKm: 5, minimumKv: 0 });
  assert.equal(r.context.substations.length, 1); assert.ok(r.context.substations[0].km > 100);
});
