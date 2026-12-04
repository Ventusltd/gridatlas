// SPDX-License-Identifier: Apache-2.0
// Run: node --test tools/satnav/orientation/wmm2025.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  WMM2025, WMM2025_COEFFICIENTS, evaluateField, declination,
  declinationSigmaDeg, decimalYear, magneticToTrue,
} from './wmm2025.mjs';
import { trueHeadingFromObservation } from './orient17a-reference-wmm.mjs';
import { relativeGuidance } from './orient17a-navigation.mjs';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const cofBytes = readFileSync(here('./wmm2025-fixtures/WMM2025.COF'));
const testValues = readFileSync(here('./wmm2025-fixtures/WMM2025_TEST_VALUES.txt'), 'utf8')
  .split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/).map(Number));
const wrap = d => ((d + 540) % 360) - 180;

test('coefficient file provenance and embedded table are byte-faithful', () => {
  assert.equal(createHash('sha256').update(cofBytes).digest('hex'), WMM2025.cofSha256);
  const lines = cofBytes.toString('utf8').split(/\r?\n/);
  assert.match(lines[0], /^\s*2025\.0\s+WMM-2025\s+11\/13\/2024\s*$/);
  const rows = lines.slice(1).filter(l => l.trim() && !l.startsWith('9999')).map(l => l.trim().split(/\s+/).map(Number));
  assert.equal(rows.length, 90);
  assert.deepEqual(WMM2025_COEFFICIENTS.map(r => [...r]), rows);
  assert.equal(createHash('sha256').update(readFileSync(here('./wmm2025-fixtures/WMM2025_TEST_VALUES.txt'))).digest('hex'),
    'e6975b093dddeb6153e0b23cc418425c438167e7c5b1dd795da379cb654f5819');
});

test('100 official WMM2025 full-precision test vectors', () => {
  assert.equal(testValues.length, 100);
  for (const [year, alt, lat, lon, D, I, Hn, X, Y, Z, F, Dd, Id, Hd, Xd, Yd, Zd, Fd] of testValues) {
    const f = evaluateField({ year, altitudeKm: alt, latitude: lat, longitude: lon });
    const at = `${year} ${alt} ${lat} ${lon}`;
    assert.ok(f.ok, at);
    // Published to 2 dp (angles) and 6 dp (nT): tolerances are rounding plus margin.
    assert.ok(Math.abs(wrap(f.declinationDeg - D)) <= 0.0051, `D ${at}`);
    assert.ok(Math.abs(f.inclinationDeg - I) <= 0.0051, `I ${at}`);
    for (const [g, e, k] of [[f.x, X, 'X'], [f.y, Y, 'Y'], [f.z, Z, 'Z'], [f.h, Hn, 'H'], [f.f, F, 'F']])
      assert.ok(Math.abs(g - e) <= 0.002, `${k} ${at} ${g} vs ${e}`);
    for (const [g, e, k] of [[f.xDot, Xd, 'Xd'], [f.yDot, Yd, 'Yd'], [f.zDot, Zd, 'Zd'], [f.hDot, Hd, 'Hd'], [f.fDot, Fd, 'Fd']])
      assert.ok(Math.abs(g - e) <= 1e-5, `${k} ${at}`);
    assert.ok(Math.abs(f.declinationDotDegPerYear - Dd) <= 1e-5, `Dd ${at}`);
    assert.ok(Math.abs(f.inclinationDotDegPerYear - Id) <= 1e-5, `Id ${at}`);
  }
});

test('NCEI WMM2025testvalues.pdf main-field rows (0.1 nT, 0.01 deg)', () => {
  const rows = [
    [2025.0, 0, 80, 0, 6521.6, 145.9, 54791.5, 1.28], [2025.0, 0, 0, 120, 39677.8, -109.6, -10580.2, -0.16],
    [2025.0, 0, -80, 240, 6117.5, 15751.9, -52022.5, 68.78], [2025.0, 100, 80, 0, 6216, 92.4, 52598.8, 0.85],
    [2025.0, 100, 0, 120, 37688.6, -96.2, -10152.1, -0.15], [2025.0, 100, -80, 240, 5907.6, 14780.3, -49540.7, 68.21],
    [2027.5, 0, 80, 0, 6500.8, 294.5, 54869.4, 2.59], [2027.5, 0, 0, 120, 39701.6, -167.4, -10381.8, -0.24],
    [2027.5, 0, -80, 240, 6200.7, 15730.3, -51783.7, 68.49], [2027.5, 100, 80, 0, 6196.7, 233.8, 52670.5, 2.16],
    [2027.5, 100, 0, 120, 37711.5, -148.7, -9969.8, -0.23], [2027.5, 100, -80, 240, 5984, 14760.1, -49317.7, 67.93],
  ];
  for (const [year, alt, lat, lon, X, Y, Z, D] of rows) {
    const f = evaluateField({ year, altitudeKm: alt, latitude: lat, longitude: lon });
    assert.ok(Math.abs(f.x - X) <= 0.051 && Math.abs(f.y - Y) <= 0.051 && Math.abs(f.z - Z) <= 0.051, `${year} ${lat} ${lon}`);
    assert.ok(Math.abs(wrap(f.declinationDeg - D)) <= 0.0051, `D ${year} ${lat} ${lon}`);
  }
});

test('epoch, altitude and input validity fail closed', () => {
  const p = { latitude: 51.75, longitude: -1.26, altitudeKm: 0 };
  assert.equal(evaluateField({ ...p, year: 2024.9999 }).ok, false);
  assert.equal(evaluateField({ ...p, year: 2025.0 }).ok, true);
  assert.equal(evaluateField({ ...p, year: 2029.9999 }).ok, true);
  assert.equal(evaluateField({ ...p, year: 2030.0 }).ok, false);
  assert.equal(evaluateField({ ...p, year: NaN }).ok, false);
  assert.equal(evaluateField({ ...p, year: 2026, altitudeKm: 851 }).ok, false);
  assert.equal(evaluateField({ ...p, year: 2026, altitudeKm: -1.01 }).ok, false);
  assert.equal(evaluateField({ ...p, year: 2026, latitude: 90 }).ok, false);
  assert.equal(evaluateField({ ...p, year: 2026, latitude: 91 }).ok, false);
  assert.equal(declination({ ...p, when: Date.UTC(2030, 0, 1) }).ok, false);
  assert.equal(declination({ ...p, when: new Date(Date.UTC(2029, 11, 31, 23, 59)) }).ok, true);
  assert.equal(declination({ ...p, when: { year: 2026.5 } }).ok, true);
});

test('decimal year is UTC and leap-year aware', () => {
  assert.equal(decimalYear(Date.UTC(2025, 0, 1)), 2025);
  assert.equal(decimalYear(Date.UTC(2028, 6, 2)), 2028 + 183 / 366); // 2028 is a leap year
  assert.equal(decimalYear(new Date(Date.UTC(2027, 6, 2, 12))), 2027 + 182.5 / 365);
  assert.ok(Number.isNaN(decimalYear(NaN)));
});

test('uncertainty interface: published error model and compass zones', () => {
  assert.equal(declinationSigmaDeg(20000), Math.sqrt(0.26 ** 2 + (5417 / 20000) ** 2));
  assert.equal(declinationSigmaDeg(0), Infinity);
  // Official vector points: H = 1504 nT (blackout) and 2164 nT (caution).
  const blackout = declination({ latitude: 89, longitude: -121, altitudeKm: 28, when: { year: 2025 } });
  assert.equal(blackout.ok, false); assert.equal(blackout.zone, 'blackout'); assert.match(blackout.reason, /blackout/);
  const caution = declination({ latitude: 80, longitude: -96, altitudeKm: 48, when: { year: 2025 } });
  assert.equal(caution.ok, true); assert.equal(caution.zone, 'caution');
  const normal = declination({ latitude: 0, longitude: 120, when: { year: 2025 } });
  assert.equal(normal.zone, 'normal');
  assert.ok(normal.sigmaDeg > 0.26 && normal.sigmaDeg < 0.33);
  assert.ok(Math.abs(normal.expectedFieldNt - 41064.3) < 0.05);
});

test('magneticToTrue: reference rules and uncertainty propagation', () => {
  const pos = { latitude: 0, longitude: 120 };
  const when = Date.UTC(2025, 0, 1);
  const mag = { reference: 'magnetic', degrees: 10, accuracyDeg: 5, timestampMs: when };
  const d = declination({ ...pos, when });
  const r = magneticToTrue(mag, pos, { when });
  assert.equal(r.heading.reference, 'true');
  assert.ok(Math.abs(r.heading.degrees - (10 + d.declinationDeg)) < 1e-12);
  assert.equal(r.heading.accuracyDeg, 5 + 2 * d.sigmaDeg);
  assert.equal(magneticToTrue(mag, pos, { when, sigmaMultiplier: 1 }).heading.accuracyDeg, 5 + d.sigmaDeg);
  assert.equal(magneticToTrue({ ...mag, degrees: 359.9 }, pos, { when }).heading.degrees < 360, true);
  const t = { reference: 'true', degrees: 1, accuracyDeg: 1, timestampMs: when };
  // A self-labelled 'true' heading is refused; a WMM-minted one is an exact no-op.
  assert.equal(magneticToTrue(t, pos).heading, null);
  assert.equal(magneticToTrue(r.heading, pos).heading, r.heading);
  assert.equal(magneticToTrue({ ...mag, reference: 'sensor' }, pos, { when }).heading, null);
  assert.equal(magneticToTrue({ ...mag, reference: 'sensor' }, pos, { when, sensorIsMagnetic: true }).heading.reference, 'true');
  assert.equal(magneticToTrue({ ...mag, accuracyDeg: null }, pos, { when }).heading, null);
  assert.equal(magneticToTrue({ ...mag, degrees: NaN }, pos, { when }).heading, null);
  assert.equal(magneticToTrue(mag, { latitude: NaN, longitude: 0 }, { when }).heading, null);
  assert.equal(magneticToTrue(mag, pos, { when: Date.UTC(2030, 0, 2) }).heading, null);
  assert.equal(magneticToTrue({ ...mag, disturbed: true }, pos, { when }).heading.disturbed, true);
  assert.equal(magneticToTrue(mag, { latitude: 89, longitude: -121, altitudeKm: 28 }, { when }).heading, null);
});

test('V9.210 boundary: trueHeadingFromObservation composes with relativeGuidance for eight headings', () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const fix = { latitude: 0, longitude: 120, accuracyM: 5, timestampMs: now };
  const D = declination({ latitude: 0, longitude: 120, when: now }).declinationDeg;
  const metrics = { distanceM: 200, bearingDeg: 0, accuracyM: 5, reason: null };
  for (let i = 0; i < 8; i++) {
    const magnetic = i * 45;
    const obs = { reference: 'magnetic', degrees: magnetic, accuracyDeg: 5, timestampMs: now, frame: 0, provenance: 'webkit-magnetic', disturbed: false };
    const h = trueHeadingFromObservation(obs, fix, now);
    assert.equal(h.reference, 'true');
    const g = relativeGuidance(metrics, h, now);
    assert.ok(Math.abs(wrap(g.relativeDeg - wrap(0 - (magnetic + D)))) < 1e-9, `heading ${magnetic}`);
    assert.equal(g.reason, null);
  }
  const base = { reference: 'magnetic', degrees: 0, accuracyDeg: 5, timestampMs: now, provenance: 'webkit-magnetic' };
  assert.equal(trueHeadingFromObservation({ ...base, provenance: 'unverified-absolute' }, fix, now), null);
  assert.equal(trueHeadingFromObservation({ ...base, reference: 'sensor' }, fix, now), null);
  assert.equal(trueHeadingFromObservation({ ...base, timestampMs: now + 1 }, fix, now), null);
  assert.equal(trueHeadingFromObservation(base, { ...fix, latitude: undefined }, now), null);
  assert.equal(trueHeadingFromObservation(null, fix, now), null);
  // Unknown accuracy stays fail-closed end to end.
  assert.equal(trueHeadingFromObservation({ ...base, accuracyDeg: null }, fix, now), null);
  assert.equal(relativeGuidance(metrics, null, now).relativeDeg, null);
});

test('dependency closure: no network, storage or imports beyond the evaluator', () => {
  const src = readFileSync(here('./wmm2025.mjs'), 'utf8');
  assert.doesNotMatch(src, /\bimport\b|\brequire\(|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|localStorage|indexedDB/);
  const adapter = readFileSync(here('./orient17a-reference-wmm.mjs'), 'utf8');
  assert.deepEqual([...adapter.matchAll(/from\s+'([^']+)'/g)].map(m => m[1]), ['./wmm2025.mjs']);
  assert.doesNotMatch(adapter, /fetch\(|XMLHttpRequest|sendBeacon|localStorage/);
});
