/* ORIENT-17A section 13 fixtures: GPS course versus compass needs deliberate alignment.
 * Run: node --test tools/satnav/orientation/orient17a-alignment-fixtures.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDisagreement, classifySeries, bearingDeg, distanceM, toFix, evaluate, syntheticWalk, DEFAULTS }
  from './orient17a-alignment-fixtures.mjs';

const T0 = 1_800_000_000_000;
/** Straight walk: speed m/s along course deg for durationS, 1 Hz fixes, headings 2 Hz.
 *  headingFn(t) gives the phone's true heading; gpsJitter(t) gives [e,n] metres; accuracy fixed. */
function walk({ speed = 1.3, course = 60, durationS = 40, accuracyM = 4, headingFn, gpsJitter = () => [0, 0],
  speedField, alignAtS = null, headingAccuracy = 8 } = {}) {
  const fixes = [], headings = [], c = course * Math.PI / 180;
  for (let s = 0; s <= durationS; s++) {
    const d = typeof speed === 'function' ? speed(s) : speed * s, [je, jn] = gpsJitter(s);
    fixes.push(toFix(d * Math.sin(c) + je, d * Math.cos(c) + jn,
      { accuracyM: typeof accuracyM === 'function' ? accuracyM(s) : accuracyM, timestampMs: T0 + s * 1000,
        ...(speedField === undefined ? {} : { speed: speedField }) }));
  }
  for (let k = 0; k <= durationS * 2; k++) {
    const t = k / 2, h = headingFn ? headingFn(t) : course;
    headings.push({ degrees: ((h % 360) + 360) % 360, accuracyDeg: headingAccuracy, timestampMs: T0 + t * 1000 });
  }
  return { fixes, headings, alignEvents: alignAtS === null ? [] : [{ timestampMs: T0 + alignAtS * 1000 }] };
}
const flags = s => classifySeries(s).filter(x => x.result === 'disagreement-with-alignment').length;
const jitter = (amp, seed = 1) => s => [amp * Math.sin(1.7 * s + seed), amp * Math.cos(2.3 * s + 2 * seed)];

test('independent spherical maths', () => {
  const a = { longitude: 0, latitude: 0 };
  assert.ok(Math.abs(distanceM(a, { longitude: 0, latitude: 0.001 }) - 111.19508) < 1e-3);
  assert.ok(Math.abs(bearingDeg(a, { longitude: 0, latitude: 0.001 }) - 0) < 1e-9);
  assert.ok(Math.abs(bearingDeg(a, { longitude: 0.001, latitude: 0 }) - 90) < 1e-9);
  assert.ok(Math.abs(bearingDeg(a, { longitude: 0, latitude: -0.001 }) - 180) < 1e-9);
  assert.ok(Math.abs(bearingDeg({ longitude: 179.9995, latitude: 10 }, { longitude: -179.9995, latitude: 10 }) - 90) < 1e-3, 'dateline');
  assert.equal(bearingDeg(a, a), null);
  const f = toFix(30, 40);
  assert.ok(Math.abs(distanceM(toFix(0, 0), f) - 50) < 0.01);
  assert.ok(Math.abs(bearingDeg(toFix(0, 0), f) - Math.atan2(30, 40) * 180 / Math.PI) < 0.01);
});

test('phone held sideways while walking straight is NOT disturbance', () => {
  for (const off of [90, -90]) {
    const s = walk({ headingFn: () => 60 + off });
    assert.equal(classifyDisagreement(s), 'alignment-not-established');
    assert.equal(flags(s), 0, 'never flagged anywhere in the walk');
    const series = classifySeries(s);
    assert.ok(series.some(x => x.diffDeg !== null && Math.abs(x.diffDeg - 90) < 1), 'disagreement is really 90 deg');
  }
});

test('stationary user', () => {
  const s = walk({ speed: 0, headingFn: () => 200 });
  assert.equal(classifyDisagreement(s), 'insufficient-motion');
  assert.equal(flags(s), 0);
  const j = walk({ speed: 0, headingFn: () => 200, gpsJitter: jitter(3) });
  assert.equal(flags(j), 0, 'GPS jitter while standing never flags');
  assert.ok(classifySeries(j).every(x => x.result === 'insufficient-motion'), 'jitter is not motion');
});

test('walking below speed threshold', () => {
  const s = walk({ speed: 0.5, durationS: 60, headingFn: () => 150 });
  assert.equal(classifyDisagreement(s), 'insufficient-motion');
  assert.equal(flags(s), 0);
  // geometric motion OK but the platform-reported speed says slow: also insufficient
  assert.equal(classifyDisagreement(walk({ speed: 1.3, speedField: 0.3 })), 'insufficient-motion');
  assert.equal(classifyDisagreement(walk({ speed: 1.3, speedField: 1.3 })), 'consistent');
});

test('under 15 m displacement', () => {
  const s = walk({ speed: 1.2, durationS: 10, headingFn: () => 150 }); // 12 m
  assert.equal(classifyDisagreement(s), 'insufficient-motion');
  assert.equal(classifyDisagreement(walk({ speed: 1.2, durationS: 14 })), 'consistent'); // 16.8 m
});

test('GPS accuracy worse than 10 m', () => {
  assert.equal(classifyDisagreement(walk({ accuracyM: 15, headingFn: () => 150 })), 'gps-too-uncertain');
  assert.equal(classifyDisagreement(walk({ accuracyM: 10 })), 'consistent', 'boundary 10 m accepted');
  // one poor fix inside the course baseline is enough to refuse
  assert.equal(classifyDisagreement(walk({ accuracyM: s => (s === 38 ? 12 : 4) })), 'gps-too-uncertain');
});

test('deliberate alignment then real 40 deg disagreement', () => {
  // explicit "align" pressed at 2 s, phone then shows 40 deg bias from 20 s (e.g. near steelwork)
  const press = walk({ alignAtS: 2, headingFn: t => 60 + (t >= 20 ? 40 : 0) });
  assert.equal(classifyDisagreement(press), 'disagreement-with-alignment');
  // automatic alignment: heading on course for > alignmentHold, then 40 deg
  const auto = walk({ headingFn: t => 60 + (t >= 25 ? 40 : 0) });
  const series = classifySeries(auto);
  assert.ok(series.some(x => x.aligned && x.result === 'consistent'), 'alignment established');
  assert.equal(classifyDisagreement(auto), 'disagreement-with-alignment');
  // explicit press with heading permanently 40 deg off (never auto-alignable) still counts
  assert.equal(classifyDisagreement(walk({ alignAtS: 2, headingFn: () => 100 })), 'disagreement-with-alignment');
  assert.equal(classifyDisagreement(walk({ headingFn: () => 100 })), 'alignment-not-established', 'same data, no press');
  // aligned and agreeing
  assert.equal(classifyDisagreement(walk({ headingFn: () => 60 })), 'consistent');
});

test('alignment lapses after a stop: user may re-orient the phone', () => {
  const speed = s => (s <= 20 ? 1.3 * s : s <= 35 ? 26 : 26 + 1.3 * (s - 35));
  const s = walk({ speed, durationS: 70, headingFn: t => (t < 32 ? 60 : 150) });
  assert.ok(classifySeries(s).some(x => x.aligned), 'aligned before the stop');
  assert.equal(flags(s), 0, 'sideways after the stop is not disturbance');
  // LIMITATION: position-only stop detection lags ~8 s (baseline still spans the walk), so a phone
  // turned within a few seconds of stopping IS misread. Doppler speed on the fix removes the lag.
  const early = walk({ speed, durationS: 70, headingFn: t => (t < 22 ? 60 : 150) });
  const stop = classifySeries(early).findIndex((x, i) => i > 20 && x.result === 'insufficient-motion');
  assert.ok(stop >= 26 && stop <= 30, 'stop detected ' + (stop - 20) + ' s late');
  assert.ok(flags(early) > 0, 'documented false flag without speed');
  for (const f of early.fixes) f.speed = f.timestampMs - T0 > 20000 && f.timestampMs - T0 <= 35000 ? 0 : 1.3;
  assert.equal(flags(early), 0, 'with fix.speed the stop is seen at once');
});

test('alignment expires after alignmentValidityS', () => {
  const s = walk({ durationS: 100, alignAtS: 1, headingFn: () => 120 });
  const series = classifySeries(s);
  assert.equal(series.at(-1).result, 'alignment-not-established');
  assert.ok(series.some(x => x.result === 'disagreement-with-alignment'));
});

test('jitter cases', () => {
  // heading noise +/-12 deg around course with GPS jitter 2 m: aligned but never flagged
  const s = walk({ durationS: 60, gpsJitter: jitter(2), headingFn: t => 60 + 12 * Math.sin(3.1 * t) });
  assert.equal(flags(s), 0);
  assert.equal(classifyDisagreement(s), 'consistent');
  // heading flicking in/out of agreement every 1 s never holds for 3 s: no auto alignment
  const flick = walk({ durationS: 60, headingFn: t => 60 + (Math.floor(t / 1) % 2 ? 70 : 0) });
  assert.equal(flags(flick), 0);
  // poor compass accuracy readings are ignored (no heading -> not established, not disturbance)
  const poor = walk({ headingFn: () => 150, headingAccuracy: 40, alignAtS: 2 });
  assert.equal(classifyDisagreement(poor), 'alignment-not-established');
  // brief aligned spike of disagreement suppressed by the optional persistence rule
  const spike = walk({ alignAtS: 2, headingFn: t => 60 + (t >= 36 ? 60 : 0), durationS: 40 });
  assert.equal(classifyDisagreement(spike), 'disagreement-with-alignment');
  assert.equal(classifyDisagreement(spike, { disagreementHoldS: 4 }), 'alignment-not-established');
});

test('results are always one of the five, and only one of them signals disturbance', () => {
  for (const kind of ['sideways', 'stationary', 'aligned-bias-press'])
    for (const x of classifySeries(syntheticWalk(kind, 5).samples))
      assert.ok(['insufficient-motion', 'gps-too-uncertain', 'alignment-not-established', 'consistent',
        'disagreement-with-alignment'].includes(x.result));
});

test('sensitivity study is reproducible and the alignment gate matters', () => {
  const a = evaluate({}, { n: 40 }), b = evaluate({}, { n: 40 });
  assert.deepEqual(a, b, 'seeded PRNG');
  assert.deepEqual(syntheticWalk('wandering', 3), syntheticWalk('wandering', 3));
  const naive = evaluate({}, { n: 40, naive: true });
  assert.ok(naive.falseRate > 2 * a.falseRate, `gate reduces false flags (${naive.falseRate} vs ${a.falseRate})`);
  assert.ok(naive.byKind.sideways > 0.5 && a.byKind.sideways < 0.1, 'sideways walks: naive flags most, gated almost none');
  const h1 = evaluate({ alignmentHoldS: 1 }, { n: 40 }), h6 = evaluate({ alignmentHoldS: 6 }, { n: 40 });
  assert.ok(h6.falseRate <= h1.falseRate && h6.missRate >= h1.missRate, 'hold trades false for missed');
  assert.equal(DEFAULTS.minSpeed, 0.8);
});
