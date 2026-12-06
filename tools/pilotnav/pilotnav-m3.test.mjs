// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (YAWRATE-29): unit tests for the camera lease, the flight model and fly-to-anywhere.
// Run: node --test tools/pilotnav/pilotnav-m3.test.mjs   (pure logic only; browser proof is pilotnav-m3-browser.py)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createCameraLease, OWNERS } from './camera-lease.mjs';
import { FAST_MPS, planFlight, cruiseStep, cruiseLeg, applyFast, altitudeForZoom, zoomForAltitude, shortestDeg } from './flight-model.mjs';
import { parseAnywhere, GRID_CAVEAT } from './anywhere.mjs';
import { distanceKm } from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import { wgs84ToBng, gridRef } from './vendor/globalgrid2050-9a12d0e/bng.mjs';

const sha = p => createHash('sha256').update(readFileSync(new URL(p, import.meta.url))).digest('hex');
const LONDON = { lng: -0.1276, lat: 51.5072, zoom: 10, bearing: 0, pitch: 0 };
const MANCHESTER = { lat: 53.4808, lon: -2.2426 };
const VIEW = { heightPx: 844, minZoom: 0, maxZoom: 22, maxPitch: 60 };

test('vendored bng.mjs is byte-identical to globalgrid2050@9a12d0e', () => {
  assert.equal(sha('./vendor/globalgrid2050-9a12d0e/bng.mjs'), '999f8363ee1d9c06b6169c0f59803d9a2ac5e2701becd596e29d74550e06971f');
});

test('lease: priority order, user always wins, equal priority replaces, stale token is inert', () => {
  assert.deepEqual(OWNERS, ['user', 'flight', 'follow', 'arrival']);
  const changes = [], revoked = [];
  const lease = createCameraLease({ onChange: h => changes.push(h) });
  const f1 = lease.acquire('flight', { onRevoke: r => revoked.push(['f1', r]) });
  assert.equal(lease.holder(), 'flight');
  assert.equal(lease.acquire('follow'), null, 'follow never steals a flight');
  assert.equal(lease.acquire('arrival'), null);
  const f2 = lease.acquire('flight', { onRevoke: r => revoked.push(['f2', r]) });
  assert.deepEqual(revoked, [['f1', 'replaced']]);
  assert.equal(lease.release(f1), false, 'a replaced token cannot release the new holder');
  assert.equal(lease.holder(), 'flight');
  const u = lease.acquire('user');
  assert.ok(u);
  assert.deepEqual(revoked.at(-1), ['f2', 'user']);
  assert.equal(lease.holds(f2), false);
  assert.equal(lease.release(u), true);
  assert.equal(lease.holder(), null);
  const fo = lease.acquire('follow', { interruptible: true });
  assert.ok(lease.acquire('flight'), 'flight pre-empts an interruptible follow');
  const ar = lease.acquire('arrival');
  assert.equal(ar, null);
  lease.revoke('test');
  assert.ok(lease.acquire('arrival', { interruptible: false }));
  assert.equal(lease.acquire('flight'), null, 'a non-interruptible lower lease still blocks a higher automatic writer');
  assert.ok(lease.acquire('user'), 'but never a user');
  assert.throws(() => lease.acquire('compass'), /unknown camera owner/);
  assert.equal(fo && typeof fo.token, 'number');
  assert.equal(changes[0], 'flight');
  assert.ok(changes.includes('user') && changes.includes(null));
});

test('FAST levels and flight durations are Pilot\'s (cosmic@36b7d03 pilot.js:92, :277-279)', () => {
  assert.deepEqual([...FAST_MPS], [140, 400, 1000, 2500]);
  const p = planFlight(LONDON, MANCHESTER, {}, VIEW);
  assert.ok(Math.abs(p.km - distanceKm(LONDON.lng, LONDON.lat, MANCHESTER.lon, MANCHESTER.lat)) < 1e-12);
  assert.equal(p.arc, true);
  assert.ok(Math.abs(p.seconds - (3 + 2.2 * Math.log2(p.km))) < 1e-12);
  assert.equal(p.peak, Math.min(12000, 400 + p.km * 60));
  const hop = planFlight(LONDON, { lat: 51.52, lon: -0.12 }, {}, VIEW);
  assert.equal(hop.arc, false);
  assert.ok(hop.seconds >= 2.2 && hop.seconds <= 5);
  assert.equal(planFlight(LONDON, { lat: 51.52, lon: -0.12 }, { fast: true }, VIEW).arc, true, 'fast:true arcs above 0.5 km');
  assert.equal(planFlight(LONDON, MANCHESTER, { fast: false }, VIEW).arc, false);
  // 100 miles in about 19 s, as the teleprint states
  const hundredMiles = planFlight(LONDON, { lat: 51.5072 + 160.934 / 111.2, lon: -0.1276 }, {}, VIEW);
  assert.ok(hundredMiles.seconds > 18 && hundredMiles.seconds < 20, hundredMiles.seconds);
});

test('a flight is ONE MapLibre call: arc = flyTo with Pilot duration and Pilot peak as minZoom; hop = easeTo', () => {
  const p = planFlight({ ...LONDON, bearing: 20, pitch: 10 }, MANCHESTER, {}, VIEW);
  assert.equal(p.method, 'flyTo');
  assert.deepEqual(p.camera.center, [MANCHESTER.lon, MANCHESTER.lat]);
  assert.deepEqual([p.camera.zoom, p.camera.bearing, p.camera.pitch], [15, 20, 10], 'heading and tilt kept, street-scale arrival');
  assert.equal(p.camera.duration, Math.round(p.seconds * 1000));
  const peakAlt = altitudeForZoom(p.camera.minZoom, (LONDON.lat + MANCHESTER.lat) / 2, 844);
  assert.ok(Math.abs(peakAlt - (altitudeForZoom(10, LONDON.lat, 844) + p.peak)) < 1e-6, 'flyTo peak = Pilot peak above the higher end');
  assert.ok(p.camera.minZoom < 10);
  const hop = planFlight(LONDON, { lat: 51.52, lon: -0.12 }, {}, VIEW);
  assert.equal(hop.method, 'easeTo'); assert.equal('minZoom' in hop.camera, false);
  assert.throws(() => { p.camera.zoom = 3; }, TypeError, 'plan is frozen');
});

test('short hop keeps the heading by default, explicit bearing/zoom/pitch win and are clamped', () => {
  const p = planFlight({ ...LONDON, bearing: 300 }, { lat: 51.51, lon: -0.13 }, { zoom: 40, pitch: 85 }, VIEW);
  assert.deepEqual([p.end.bearing, p.end.zoom, p.end.pitch, p.camera.bearing], [300, 22, 60, 300]);
  const q = planFlight({ ...LONDON, bearing: 350 }, { lat: 51.51, lon: -0.13 }, { bearing: 10 }, VIEW);
  assert.equal(q.camera.bearing, 370, 'turns the short way through north (MapLibre takes 370 as 10 via +20)');
});

test('antimeridian: the flight goes the short way', () => {
  const p = planFlight({ lng: 179, lat: 0, zoom: 5, bearing: 0, pitch: 0 }, { lat: 0, lon: -179 }, {}, VIEW);
  assert.ok(Math.abs(p.camera.center[0] - 181) < 1e-9, p.camera.center[0]);
  assert.ok(p.km < 250);
});

test('bad coordinates are refused before any camera pose exists', () => {
  for (const to of [{ lat: 91, lon: 0 }, { lat: 86, lon: 0 }, { lat: NaN, lon: 0 }, { lat: 0, lon: 181 }, null]) {
    assert.throws(() => planFlight(LONDON, to, {}, VIEW), /bad coordinate/);
  }
});

test('zoom <-> altitude round-trips and matches the MapLibre default field of view', () => {
  for (const z of [3, 10, 15.5, 20]) assert.ok(Math.abs(zoomForAltitude(altitudeForZoom(z, 52, 844), 52, 844) - z) < 1e-9);
  // 512 px tiles, 1.5 x height camera distance: zoom 18 at 52 N on an 844 px map is about 233 m
  assert.ok(Math.abs(altitudeForZoom(18, 52, 844) - 232.72) < 0.05);
});

test('FAST: levels set the cruise, speed eases (no jumps), the view climbs with speed, level 0 settles back', () => {
  let s = { ...LONDON, zoom: 16, speed: 0, cruise: 0, fast: 0, settle: false };
  s = applyFast(s, 3);
  assert.equal(s.cruise, 2500); assert.equal(s.homeZoom, 16);
  let maxJump = 0, prev = 0;
  for (let i = 0; i < 600; i++) { s = cruiseStep(s, 1 / 60, {}, VIEW); maxJump = Math.max(maxJump, s.speed - prev); prev = s.speed; }
  assert.ok(maxJump <= 600 / 60 + 1e-9, `acceleration capped (${maxJump})`);
  assert.ok(s.speed > 2400, s.speed);
  assert.ok(altitudeForZoom(s.zoom, s.lat, 844) > 2500 * 2.5 * 0.9, 'altitude floor ~ speed x 2.5 s');
  assert.ok(s.lat > LONDON.lat, 'flies along the heading (north)');
  s = applyFast(s, 0);
  assert.equal(s.cruise, 60);
  for (let i = 0; i < 3600; i++) s = cruiseStep(s, 1 / 30, {}, VIEW);
  assert.ok(s.speed <= 61 && Math.abs(s.zoom - 16) < 0.05, `settles back to the chosen zoom (${s.zoom})`);
  const turned = cruiseStep({ ...s, bearing: 359 }, 0.1, { turn: 1 }, VIEW);
  assert.ok(turned.bearing > 0 && turned.bearing < 10);
  assert.equal(shortestDeg(350, 10), 20);
  const leg = cruiseLeg({ ...s, cruise: 100, speed: 100, settle: false, bearing: 90 }, 0.4, {}, VIEW);
  assert.ok(Math.abs(distanceKm(s.lng, s.lat, leg.lng, leg.lat) - 0.04) < 0.002, 'a 0.4 s leg at 100 m/s moves ~40 m');
});

test('fly to anywhere: lat/lon, DMS, SatNav links, OS grid refs; places go to GridAtlas search', () => {
  const a = parseAnywhere('51.5072, -0.1276');
  assert.deepEqual([a.ok, a.kind, a.lat, a.lon], [true, 'latlon', 51.5072, -0.1276]);
  assert.match(a.note, /Location only/);
  const d = parseAnywhere('51°30\'26"N 0°7\'39"W');
  assert.ok(d.ok && Math.abs(d.lat - 51.507222) < 1e-6 && Math.abs(d.lon + 0.1275) < 1e-9);
  const link = parseAnywhere('https://example.invalid/satnav/?latitude=52.1&longitude=-1.2&mode=compass&name=Site');
  assert.deepEqual([link.ok, link.lat, link.lon, link.label], [true, 52.1, -1.2, 'Site']);
  assert.equal(parseAnywhere('?latitude=52&latitude=53&longitude=1').ok, false, 'SatNav duplicate rule applies');
  // OS grid: the converted point maps back to the same 10-figure reference (bng.mjs round trip)
  const g = parseAnywhere('TQ 30080 80000');
  assert.equal(g.kind, 'bng'); assert.ok(g.note.startsWith(GRID_CAVEAT));
  const back = wgs84ToBng(g.lat, g.lon);
  assert.equal(gridRef(back.e, back.n, 10), 'TQ 30080 80000');
  const sq = parseAnywhere('TQ3080');
  const sb = wgs84ToBng(sq.lat, sq.lon);
  assert.ok(Math.abs(sb.e - 530500) < 1e-3 && Math.abs(sb.n - 180500) < 1e-3, 'a 1 km reference flies to its square centre');
  const en = parseAnywhere('530080, 180000');
  assert.equal(en.kind, 'bng');
  assert.equal(parseAnywhere('TQ 123 4567').ok, false, 'unbalanced digits refused with bng.mjs\'s message');
  assert.match(parseAnywhere('TQ 123 4567').reason, /unbalanced/);
  assert.equal(parseAnywhere('91, 0').ok, false);
  assert.equal(parseAnywhere('86, 0').ok, false, 'beyond what the map can show');
  const p = parseAnywhere('Didcot A');
  assert.deepEqual([p.ok, p.kind, p.query], [false, 'place', 'Didcot A']);
  assert.equal(parseAnywhere('  ').ok, false);
});
