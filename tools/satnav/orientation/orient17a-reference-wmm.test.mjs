// SPDX-License-Identifier: Apache-2.0
// Run: node --test tools/satnav/orientation/orient17a-reference-wmm.test.mjs
// Boundary hardening: altitude (no clamping), expiry warning, input bypasses,
// 'true' passthrough, double correction and the bounded declination cache.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  declination, magneticToTrue, wmmExpiryStatus, isWmmCorrected, createDeclinationCache,
  WMM2025_REPLACE_SOON_MS, WMM2025_EXPIRES_MS,
} from './wmm2025.mjs';
import {
  trueHeadingFromObservation, evaluateObservation, altitudeFromFix, BOUNDARY_LIMITS, declinationCacheStats,
} from './orient17a-reference-wmm.mjs';
import { relativeGuidance } from './orient17a-navigation.mjs';

const OXFORD = { latitude: 51.752, longitude: -1.2577 };
const NOW = Date.UTC(2026, 11, 4, 12);
const fix = (extra = {}) => ({ ...OXFORD, accuracyM: 5, timestampMs: NOW, ...extra });
const obs = (extra = {}) => ({ reference: 'magnetic', degrees: 90, accuracyDeg: 10, timestampMs: NOW, frame: 0, provenance: 'webkit-magnetic', disturbed: false, ...extra });

test('Oxford declination vs altitude reproduces the scope figures', () => {
  const at = km => declination({ ...OXFORD, altitudeKm: km, when: Date.UTC(2026, 11, 4) }).declinationDeg;
  assert.equal(at(0).toFixed(5), '0.84438');
  assert.equal(at(0.5).toFixed(5), '0.84346');
  assert.equal(at(1).toFixed(5), '0.84254');
  assert.equal(at(5).toFixed(5), '0.83517');
  const sigma = declination({ ...OXFORD, when: NOW }).sigmaDeg;
  assert.ok(Math.abs(at(1.345) - at(0)) / sigma < 0.01, 'Ben Nevis height costs under 1% of sigmaD');
});

test('altitude: invalid or unverifiable values are assumed-0km, never clamped', () => {
  const good = { altitudeAccuracy: 10 };
  for (const [label, f] of [
    ['missing', {}], ['NaN', { altitude: NaN, ...good }], ['null', { altitude: null, ...good }],
    ['Infinity', { altitude: Infinity, ...good }], ['-Infinity', { altitude: -Infinity, ...good }],
    ['900 km', { altitude: 900_000, ...good }], ['-5 km', { altitude: -5000, ...good }],
    ['string', { altitude: '200', ...good }], ['no accuracy', { altitude: 200 }],
    ['accuracy 0', { altitude: 200, altitudeAccuracy: 0 }], ['accuracy negative', { altitude: 200, altitudeAccuracy: -1 }],
    ['accuracy NaN', { altitude: 200, altitudeAccuracy: NaN }], ['accuracy poor', { altitude: 200, altitudeAccuracy: 5000 }],
  ]) {
    const a = altitudeFromFix(f);
    assert.equal(a.altitudeSource, 'assumed-0km', label);
    assert.equal(a.altitudeKm, 0, label);
    const h = trueHeadingFromObservation(obs(), fix(f), NOW);
    assert.equal(h.source.altitudeSource, 'assumed-0km', `heading ${label}`);
    assert.equal(h.source.altitudeKm, 0, `heading ${label}`);
  }
});

test('altitude: valid 0.2 km with accuracy is measured and used', () => {
  const a = altitudeFromFix({ altitude: 200, altitudeAccuracy: 8 });
  assert.deepEqual(a, { altitudeKm: 0.2, altitudeSource: 'measured', reason: null });
  assert.equal(altitudeFromFix({ altitudeM: 200, altitudeAccuracyM: 8 }).altitudeSource, 'measured');
  const h = trueHeadingFromObservation(obs(), fix({ altitude: 200, altitudeAccuracy: 8 }), NOW);
  assert.equal(h.source.altitudeSource, 'measured');
  assert.equal(h.source.altitudeKm, 0.2);
  const D = declination({ ...OXFORD, altitudeKm: 0.2, when: NOW }).declinationDeg;
  // The boundary's cache may reuse a result within 1 km of altitude; the bound is ~0.002 deg.
  assert.ok(Math.abs(h.degrees - (90 + D)) < 0.003);
  const exact = magneticToTrue(obs(), { ...OXFORD, altitudeKm: 0.2 }, { when: NOW });
  assert.ok(Math.abs(exact.heading.degrees - (90 + D)) < 1e-12, 'uncached evaluation is exact');
  // Boundary: domain edge -1 km is valid, just below is not.
  assert.equal(altitudeFromFix({ altitude: -1000, altitudeAccuracy: 5 }).altitudeSource, 'measured');
  assert.equal(altitudeFromFix({ altitude: -1000.001, altitudeAccuracy: 5 }).altitudeSource, 'assumed-0km');
});

test('2030 validity: expiry status and build-date guard', () => {
  assert.equal(wmmExpiryStatus(Date.UTC(2026, 11, 4)), 'ok');
  assert.equal(wmmExpiryStatus(WMM2025_REPLACE_SOON_MS - 1), 'ok');
  assert.equal(wmmExpiryStatus(WMM2025_REPLACE_SOON_MS), 'replace-soon');
  assert.equal(wmmExpiryStatus(WMM2025_EXPIRES_MS - 1), 'replace-soon');
  assert.equal(wmmExpiryStatus(WMM2025_EXPIRES_MS), 'expired');
  assert.equal(wmmExpiryStatus(Date.UTC(2024, 11, 31)), 'not-yet-valid');
  assert.equal(wmmExpiryStatus(NaN), 'expired');
  assert.equal(wmmExpiryStatus(new Date(Date.UTC(2029, 8, 1))), 'replace-soon');
  const late = Date.UTC(2029, 11, 31, 23, 59, 59);
  assert.equal(evaluateObservation(obs({ timestampMs: late }), fix({ timestampMs: late }), late).expiry, 'replace-soon');
  const after = WMM2025_EXPIRES_MS + 1000;
  assert.equal(trueHeadingFromObservation(obs({ timestampMs: after }), fix({ timestampMs: after }), after), null);
  // Deliberate tripwire: this test starts failing on 1 October 2029, three months
  // before the evaluator fails closed, so CI forces the WMM2030 replacement.
  assert.ok(Date.now() < Date.UTC(2029, 9, 1),
    'WMM2025 expires 2030-01-01: replace with WMM2030 coefficients (NCEI) before release');
});

test('position bypasses: strings, ranges, -0 and the antimeridian', () => {
  for (const bad of [{ latitude: '51.75' }, { longitude: '-1.25' }, { latitude: 91 }, { latitude: NaN },
    { longitude: 181 }, { longitude: 359 }, { longitude: -181 }, { latitude: null }, { longitude: undefined }])
    assert.equal(trueHeadingFromObservation(obs(), fix(bad), NOW), null, JSON.stringify(bad));
  const a = trueHeadingFromObservation(obs(), fix({ latitude: 0, longitude: 180 }), NOW);
  const b = trueHeadingFromObservation(obs(), fix({ latitude: 0, longitude: -180 }), NOW);
  assert.ok(Math.abs(a.degrees - b.degrees) < 1e-9, '180 and -180 agree');
  const z = trueHeadingFromObservation(obs(), fix({ latitude: -0, longitude: -0 }), NOW);
  const p = trueHeadingFromObservation(obs(), fix({ latitude: 0, longitude: 0 }), NOW);
  assert.equal(z.degrees, p.degrees);
  assert.equal(trueHeadingFromObservation(obs(), fix({ latitude: 90 }), NOW), null, 'pole refused by evaluator');
});

test('heading and accuracy bypasses', () => {
  for (const [label, o] of [
    ['accuracy 0', { accuracyDeg: 0 }], ['accuracy -1 (WebKit uncalibrated)', { accuracyDeg: -1 }],
    ['accuracy NaN', { accuracyDeg: NaN }], ['accuracy null', { accuracyDeg: null }], ['accuracy huge', { accuracyDeg: 1e9 }],
    ['accuracy string', { accuracyDeg: '10' }], ['degrees 360', { degrees: 360 }], ['degrees -1', { degrees: -1 }],
    ['degrees string', { degrees: '90' }], ['reference true', { reference: 'true' }], ['reference sensor', { reference: 'sensor' }],
    ['provenance unverified-absolute', { provenance: 'unverified-absolute' }], ['provenance missing', { provenance: undefined }],
  ]) assert.equal(trueHeadingFromObservation(obs(o), fix(), NOW), null, label);
  assert.ok(trueHeadingFromObservation(obs({ accuracyDeg: BOUNDARY_LIMITS.maxHeadingAccuracyDeg }), fix(), NOW));
  // A 180 deg accuracy is accepted at the boundary but relativeGuidance() still refuses it.
  const wide = trueHeadingFromObservation(obs({ accuracyDeg: 180 }), fix(), NOW);
  assert.equal(relativeGuidance({ distanceM: 200, bearingDeg: 0, accuracyM: 5 }, wide, NOW).relativeDeg, null);
});

test('time bypasses: future, stale and fix older than heading', () => {
  assert.equal(trueHeadingFromObservation(obs({ timestampMs: NOW + 1 }), fix(), NOW), null, 'future heading');
  assert.equal(trueHeadingFromObservation(obs({ timestampMs: NOW - 3001 }), fix(), NOW), null, 'stale heading');
  assert.ok(trueHeadingFromObservation(obs({ timestampMs: NOW - 3000 }), fix(), NOW), '3000 ms is the limit');
  assert.equal(trueHeadingFromObservation(obs(), fix({ timestampMs: NOW + 1 }), NOW), null, 'future fix');
  assert.equal(trueHeadingFromObservation(obs(), fix({ timestampMs: NOW - 10001 }), NOW), null, 'stale fix');
  assert.equal(trueHeadingFromObservation(obs(), fix({ timestampMs: undefined }), NOW), null, 'fix without time');
  // A fix up to 10 s older than the heading is fine: declination moves <0.01 deg per km.
  assert.ok(trueHeadingFromObservation(obs(), fix({ timestampMs: NOW - 9000 }), NOW));
  assert.equal(trueHeadingFromObservation(obs(), fix(), NaN), null, 'clock NaN');
});

test("'true' passthrough and double correction", () => {
  const forged = { reference: 'true', degrees: 10, accuracyDeg: 1, timestampMs: NOW, disturbed: false };
  assert.equal(magneticToTrue(forged, OXFORD, { when: NOW }).heading, null, 'self-labelled true refused');
  assert.equal(isWmmCorrected(forged), false);
  const h = trueHeadingFromObservation(obs(), fix(), NOW);
  assert.equal(isWmmCorrected(h), true);
  assert.ok(Object.isFrozen(h) && Object.isFrozen(h.source));
  assert.equal(magneticToTrue(h, OXFORD, { when: NOW }).heading, h, 'second application is the same object');
  assert.equal(trueHeadingFromObservation(h, fix(), NOW), null, 'corrected output cannot re-enter the boundary');
  const copy = { ...h };
  assert.equal(isWmmCorrected(copy), false, 'a copy loses the mint');
  assert.equal(magneticToTrue(copy, OXFORD, { when: NOW }).heading, null);
});

test('blackout and caution zones', () => {
  const t = Date.UTC(2025, 0, 1, 0, 0, 1);
  const blk = { latitude: 89, longitude: -121, altitude: 28_000, altitudeAccuracy: 10, accuracyM: 5, timestampMs: t };
  assert.equal(evaluateObservation(obs({ timestampMs: t }), blk, t).heading, null);
  assert.match(evaluateObservation(obs({ timestampMs: t }), blk, t).reason, /blackout/);
  const cau = { latitude: 80, longitude: -96, altitude: 48_000, altitudeAccuracy: 10, accuracyM: 5, timestampMs: t };
  assert.equal(trueHeadingFromObservation(obs({ timestampMs: t }), cau, t), null, 'caution zone refused');
  assert.match(evaluateObservation(obs({ timestampMs: t }), cau, t).reason, /caution/);
  // Review finding: caution point A then blackout point B 891 m away must not reuse A.
  const n = Date.UTC(2026, 11, 4, 12);
  const A = { latitude: -61.671, longitude: 136, accuracyM: 5, timestampMs: n };
  const B = { latitude: -61.679, longitude: 136, accuracyM: 5, timestampMs: n };
  evaluateObservation(obs({ timestampMs: n }), A, n);
  const rb = evaluateObservation(obs({ timestampMs: n }), B, n);
  assert.equal(rb.heading, null); assert.match(rb.reason, /blackout/);
});

test('declination cache: bounded reuse, ok-only, untrusted caches ignored', () => {
  const c = createDeclinationCache();
  const p = { ...OXFORD, altitudeKm: 0 };
  const d1 = c.get(p, NOW);
  assert.equal(c.get({ ...p, latitude: p.latitude + 0.008 }, NOW + 3_600_000), d1, '~0.9 km and 1 h reuse');
  assert.notEqual(c.get({ ...p, latitude: p.latitude + 0.0095 }, NOW), d1, '>1 km recomputes');
  const d2 = c.get(p, NOW);
  assert.notEqual(c.get(p, NOW + 86_400_001), d2, '>1 day recomputes');
  const d3 = c.get(p, NOW);
  assert.notEqual(c.get({ ...p, altitudeKm: 1.5 }, NOW), d3, '>1 km altitude recomputes');
  // Cache must not carry a valid result across the 2030 cliff.
  c.get(p, WMM2025_EXPIRES_MS - 1000);
  assert.equal(c.get(p, WMM2025_EXPIRES_MS + 1000).ok, false);
  // Reuse error is bounded worldwide, not only in GB: random normal-zone points.
  let s = 11; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  let worst = 0;
  for (let i = 0; i < 3000; i++) {
    const w = createDeclinationCache();
    const q = { latitude: -85 + 170 * rnd(), longitude: -180 + 360 * rnd(), altitudeKm: 0 };
    const d0 = w.get(q, NOW); const r = w.stats().radiusM; if (!r) continue;
    const ang = 2 * Math.PI * rnd(), m = r * 0.999;
    const q2 = { ...q, latitude: q.latitude + m * Math.cos(ang) / 111_320, longitude: q.longitude + m * Math.sin(ang) / (111_320 * Math.cos(q.latitude * Math.PI / 180)) };
    if (w.get(q2, NOW) !== d0) continue;
    const exact = declination({ ...q2, when: NOW }).declinationDeg;
    worst = Math.max(worst, Math.abs(((exact - d0.declinationDeg + 540) % 360) - 180));
  }
  assert.ok(worst < 0.015, `worldwide reuse error ${worst}`);
  // A forged cache object is ignored, not trusted.
  const forgedCache = { get: () => ({ ok: true, declinationDeg: 45, sigmaDeg: 0, zone: 'normal', model: 'WMM-2025' }) };
  const r = magneticToTrue(obs(), OXFORD, { when: NOW, cache: forgedCache });
  assert.ok(Math.abs(r.heading.degrees - 90 - 45) > 40);
  // The boundary's own cache is hit on repeated renders.
  const before = declinationCacheStats().hits;
  for (let i = 0; i < 20; i++) trueHeadingFromObservation(obs({ timestampMs: NOW + i * 250 }), fix({ timestampMs: NOW + i * 250 }), NOW + i * 250);
  assert.ok(declinationCacheStats().hits - before >= 19);
});
