// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A arrival acceptance (mandate section 14), Claude support branch.
//
// An INDEPENDENT reference arrival rule is written here (it does not reuse
// createArrival). Each case is replayed through the reference model and through
// the staged modules in <targetDir>:
//   tools/satnav/walk/orient17a-continuity-direct.mjs   (createDirectWalk)
//   tools/satnav/guidance/orient17a-continuity-ordered.mjs (via the walk)
//   tools/satnav/orientation/orient17a-navigation.mjs   (createArrival, raw)
// and the per-step traces are compared.
//
// Reference rule: arrival is confirmed only with >=3 strictly increasing
// qualifying fixes (distance + accuracy <= 15 m, accuracy > 0, not stale
// > 10 s, not future) spanning >= 2000 ms with every consecutive gap
// <= 2500 ms. Duplicate timestamps never count (ignored, no reset); an
// out-of-order fix resets; a gap > 2500 ms resets; a non-qualifying fix resets;
// a change of destination resets; suspension clears evidence and rejects fixes
// timestamped before the resume instant; restart returns to waypoint 0.
//
// node tools/satnav/orientation/orient17a-arrival-acceptance.mjs --target <dir>
import { resolveModules } from './orient17a-generation.mjs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const RADIUS_M = 15, MAX_GAP_MS = 2500, MIN_SPAN_MS = 2000, MIN_FIXES = 3, MAX_AGE_MS = 10000;
const R_EARTH = 6378137; // GridAtlas radius used by ORIENT-17A geometry
const VENDOR = 'tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29';
const DEG = 180 / Math.PI;

// ---------- independent reference ----------
function refDistanceM([lon1, lat1], [lon2, lat2]) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
const sameTargets = (a, b) => a.length === b.length && a.every((p, i) => p.id === b[i].id
  && p.coordinate[0] === b[i].coordinate[0] && p.coordinate[1] === b[i].coordinate[1]);

function createReference() {
  let targets = [], idx = 0, streak = [], last = -Infinity, notBefore = -Infinity;
  const clear = () => { streak = []; };
  const state = () => (targets.length && idx >= targets.length ? 'C' : String(idx));
  return {
    setTargets(next) {
      if (sameTargets(next, targets)) return;
      // keep visited prefix that is unchanged; evidence for the active target is cleared
      let keep = 0;
      while (keep < idx && keep < next.length && sameTargets([next[keep]], [targets[keep]])) keep++;
      targets = next.map(p => ({ id: p.id, coordinate: [...p.coordinate] }));
      idx = keep; clear(); last = -Infinity;
    },
    suspend(at) { clear(); notBefore = Math.max(notBefore, at); },
    restart() { idx = 0; clear(); last = -Infinity; },
    locate(fix, now) {
      if (!targets.length) return 'choose';
      if (idx >= targets.length) return 'C';
      const usable = fix && [fix.longitude, fix.latitude, fix.accuracyM, fix.timestampMs, now].every(Number.isFinite)
        && fix.accuracyM > 0 && fix.timestampMs <= now && now - fix.timestampMs <= MAX_AGE_MS
        && fix.timestampMs >= notBefore;
      if (!usable) { clear(); return state(); }
      const t = fix.timestampMs;
      if (t === last) return state();               // duplicate: never counts, never resets
      if (t < last) { clear(); return state(); }    // out of order: reset
      const d = refDistanceM([fix.longitude, fix.latitude], targets[idx].coordinate);
      const gapOk = t - last <= MAX_GAP_MS;
      last = t;
      if (!(d + fix.accuracyM <= RADIUS_M)) { clear(); return state(); }
      if (!gapOk) clear();
      streak.push(t);
      if (streak.length >= MIN_FIXES && t - streak[0] >= MIN_SPAN_MS) { idx++; clear(); }
      return state();
    },
  };
}

// ---------- replay ----------
// Step kinds: {t, lat, lon?, acc?, now?} fix | {suspend: at} | {restart: true}
// | {targets: pins} | {nullFix: now}. All times relative to base.
function replay(engine, pins, steps, base, normalise) {
  engine.setTargets(pins);
  const out = [];
  let prev = '0';
  const norm = r => (prev = normalise(r, prev));
  for (const s of steps) {
    if (s.suspend !== undefined) { engine.suspend(base + s.suspend); out.push('S'); continue; }
    if (s.restart) { engine.restart(); out.push('R'); continue; }
    if (s.targets) { engine.setTargets(s.targets); out.push('T'); continue; }
    if (s.nullFix !== undefined) { out.push(norm(engine.locate(null, base + s.nullFix))); continue; }
    const fix = { longitude: s.lon ?? 0, latitude: s.lat ?? 0, accuracyM: s.acc ?? 3, timestampMs: base + s.t };
    out.push(norm(engine.locate(fix, base + (s.now ?? s.t))));
  }
  return out.join(' ');
}
// A top-level 'waiting' from the walk carries no targetIndex; that is not a loss
// of progress, so the previously reported index is carried forward.
const normWalk = (r, prev) => (r?.status === 'complete' ? 'C' : r?.targetIndex == null ? prev : String(r.targetIndex));
const normRef = r => r;

function rawArrivalTrace(nav, pins, steps, base) {
  // createArrival on its own, single target, keyed by pin id (its documented key).
  let target = pins[0];
  const arrival = nav.createArrival();
  const out = [];
  let done = false;
  for (const s of steps) {
    if (s.targets) { target = s.targets[0]; out.push('T'); continue; }
    if (s.nullFix !== undefined) {
      out.push(done ? 'C' : (arrival.observe({ fix: null, metrics: {}, key: target.id, now: base + s.nullFix }) ? (done = true, 'C') : '0'));
      continue;
    }
    const fix = { longitude: s.lon ?? 0, latitude: s.lat ?? 0, accuracyM: s.acc ?? 3, timestampMs: base + s.t };
    const now = base + (s.now ?? s.t);
    if (!done && arrival.observe({ fix, metrics: nav.geometry(fix, target.coordinate, now), key: target.id, now })) done = true;
    out.push(done ? 'C' : '0');
  }
  return out.join(' ');
}

// ---------- cases ----------
const A = { id: 'a', coordinate: [0, 0] };
const B = { id: 'b', coordinate: [0, 0.001] };       // ~111 m north of A
const latFor = m => (m / R_EARTH) * DEG;              // metres north along meridian 0
const at = (t, extra = {}) => ({ t, lat: 0, ...extra });
const atB = (t, extra = {}) => ({ t, lat: 0.001, ...extra });

function cases() {
  return [
    { id: 'A1 three fixes over 2 s, gaps 1 s', pins: [A], steps: [at(0), at(1000), at(2000)] },
    { id: 'A2 three fixes, gaps exactly 2500 ms (max-gap edge)', pins: [A], steps: [at(0), at(2500), at(5000)],
      note: 'createArrival window filter t-x <= maxGap+minSpan (4500 ms) drops the first fix' },
    { id: 'A2b steady 2300 ms cadence must eventually arrive', pins: [A], steps: [0, 2300, 4600, 6900, 9200].map(t => at(t)),
      note: 'with any steady gap > 2250 ms the 4500 ms window never holds 3 fixes, so arrival never confirms' },
    { id: 'A3 three fixes spanning only 1.5 s', pins: [A], steps: [at(0), at(750), at(1500)] },
    { id: 'A4 duplicate timestamps never count', pins: [A], steps: [at(0), at(1000), at(1000, { now: 1500 }), at(1000, { now: 2000 }), at(2000)] },
    { id: 'A5 duplicate-only cannot reach 3', pins: [A], steps: [at(0), at(2000), at(2000, { now: 2400 }), at(2000, { now: 3000 })] },
    { id: 'A6 out-of-order fix resets', pins: [A], steps: [at(0), at(1000), at(500, { now: 1100 }), at(2000), at(3000), at(4000)] },
    { id: 'A7 gap 2600 ms resets', pins: [A], steps: [at(0), at(1000), at(3600), at(4600), at(5600)] },
    { id: 'A8 one poor-accuracy (20 m) fix mid-sequence resets', pins: [A], steps: [at(0), at(1000), at(1500, { acc: 20 }), at(2000), at(3000), at(4000)] },
    { id: 'A9 zero accuracy mid-sequence resets', pins: [A], steps: [at(0), at(1000), at(1500, { acc: 0 }), at(2000), at(3000), at(4000)] },
    { id: 'A10 change of destination (new id) mid-sequence resets', pins: [A],
      steps: [at(0), at(1000), { targets: [{ id: 'a2', coordinate: [0, 1e-7] }] }, at(2000), at(3000), at(4000)] },
    { id: 'A11 change of destination (same id, moved 1 cm) resets', pins: [A],
      note: 'createArrival resets only when key (pin id) changes; an edited coordinate with the same id keeps evidence',
      steps: [at(0), at(1000), { targets: [{ id: 'a', coordinate: [0, 1e-7] }] }, at(2000), at(3000), at(4000)] },
    { id: 'A12 stale fix (age 10.001 s) mid-sequence resets', pins: [A], steps: [at(0), at(1000), at(1500, { now: 11501 }), at(11600), at(12600), at(13600)] },
    { id: 'A13 future fix resets', pins: [A], steps: [at(0), at(1000), at(1600, { now: 1500 }), at(2000), at(3000), at(4000)] },
    { id: 'A14 boundary: distance 10 m + accuracy 5 m = 15 m', pins: [A],
      steps: [0, 1000, 2000].map(t => at(t, { lat: latFor(10), acc: 5 })) },
    { id: 'A15 boundary: distance 0 m + accuracy 15 m = 15 m', pins: [A], steps: [0, 1000, 2000].map(t => at(t, { acc: 15 })) },
    { id: 'A16 boundary: 10.01 m + 5 m = 15.01 m (outside)', pins: [A],
      steps: [0, 1000, 2000].map(t => at(t, { lat: latFor(10.01), acc: 5 })) },
    { id: 'A17 repeated unusable renders (null fix) do not advance', pins: [A],
      steps: [at(0), at(1000), { nullFix: 1200 }, { nullFix: 1400 }, { nullFix: 1600 }, at(2000), at(3000), at(4000)] },
    { id: 'A18 repeated re-renders of the same fix do not advance', pins: [A],
      steps: [at(0), at(1000), ...[1200, 1600, 2400, 5000].map(n => at(1000, { now: n })), at(2000, { now: 5100 })] },
    // multi-waypoint, via createDirectWalk -> continuity-ordered
    { id: 'M1 multi: suspend keeps visited, clears incomplete evidence', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), atB(3000), atB(4000), { suspend: 4500 }, atB(5000), atB(6000), atB(7000)] },
    { id: 'M2 multi: fixes timestamped before resume are rejected', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), { suspend: 5000 }, atB(3000, { now: 5100 }), atB(4000, { now: 5200 }),
        atB(4900, { now: 5300 }), atB(5000), atB(6000), atB(7000)] },
    { id: 'M3 multi: explicit restart resets progress to waypoint 0', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), atB(3000), { restart: true }, atB(4000), atB(5000), atB(6000), at(7000), at(8000), at(9000)] },
    { id: 'M4 multi: duplicate render cannot visit a second pin', pins: [A, { id: 'b0', coordinate: [0, 1e-7] }], walkOnly: true,
      steps: [at(0), at(1000), at(2000), at(2000, { now: 2100 }), at(2000, { now: 2200 }), at(2000, { now: 2300 })] },
    { id: 'M5 multi: editing the active target mid-sequence resets', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), atB(3000), atB(4000), { targets: [A, { id: 'b', coordinate: [0, 0.001 + 1e-7] }] },
        atB(5000), atB(6000), atB(7000)] },
    { id: 'M6 multi: gap 2600 ms on second leg resets', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), atB(3000), atB(4000), atB(6600), atB(7600), atB(8600)] },
    { id: 'M7 multi: poor-accuracy fix mid second leg resets', pins: [A, B], walkOnly: true,
      steps: [at(0), at(1000), at(2000), atB(3000), atB(4000), atB(4500, { acc: 20 }), atB(5000), atB(6000), atB(7000)] },
  ];
}

export async function run(targetDir) {
  const dir = resolve(targetDir);
  const imp = p => import(pathToFileURL(resolve(dir, p)).href);
  const [walkMod, nav, maths, compass] = await Promise.all([
    imp(resolveModules(targetDir).direct),
    imp(resolveModules(targetDir).navigation),
    imp(`${VENDOR}/vendor/grid-distance-maths/src/geodesy.mjs`),
    imp(`${VENDOR}/nav/compass.mjs`),
  ]);
  const results = [];
  for (const c of cases()) {
    // setTargets/restart stamp notBefore = Date.now(); keep fixes after that, like ChatGPT's test.
    const base = Date.now() + 1000;
    const expected = replay(createReference(), c.pins, c.steps, base, normRef);
    const walkTrace = replay(walkMod.createDirectWalk(maths, compass), c.pins, c.steps, base, normWalk);
    const hasOps = c.steps.some(s => s.suspend !== undefined || s.restart);
    const rawTrace = !c.walkOnly && !hasOps ? rawArrivalTrace(nav, c.pins, c.steps, base) : null;
    const walkOk = walkTrace === expected;
    const rawOk = rawTrace === null || rawTrace === expected;
    const actual = rawTrace === null ? `walk=${walkTrace}` : `walk=${walkTrace} | createArrival=${rawTrace}`;
    const note = [walkOk ? '' : 'walk mismatch', rawOk ? '' : 'createArrival mismatch', c.note && !(walkOk && rawOk) ? c.note : '']
      .filter(Boolean).join('; ');
    results.push({ id: c.id, pass: walkOk && rawOk, expected, actual, note });
  }

  // Wall-clock dependency probe: identical relative replay but with fix times
  // in the past relative to the wall clock (as a recorded trace would be).
  {
    const base = Date.now() - 60_000;
    const steps = [at(0), at(1000), at(2000)];
    const expected = replay(createReference(), [A], steps, base, normRef);
    const walkTrace = replay(walkMod.createDirectWalk(maths, compass), [A], steps, base, normWalk);
    results.push({ id: 'W1 INFO replay with past base (wall-clock dependency probe)', informational: true,
      pass: walkTrace === expected, expected, actual: `walk=${walkTrace}`,
      note: walkTrace === expected ? 'no wall-clock dependency observed'
        : 'setTargets()/restart() stamp notBefore=Date.now(); fixes older than the call are rejected regardless of the now argument' });
  }
  const counted = results.filter(r => !r.informational);
  return { cases: results, pass: counted.filter(r => r.pass).length, fail: counted.filter(r => !r.pass).length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--target');
  if (i < 0 || !process.argv[i + 1]) { console.error('usage: --target <dir>'); process.exit(2); }
  const res = await run(process.argv[i + 1]);
  console.log('Trace legend: per step, 0/1 = active target index, C = complete, S = suspend, R = restart, T = targets changed');
  for (const r of res.cases) {
    console.log(`${r.pass ? 'PASS    ' : r.informational ? 'INFO    ' : 'MISMATCH'} ${r.id}`);
    console.log(`         expected ${r.expected}`);
    console.log(`         actual   ${r.actual}${r.note ? `\n         note     ${r.note}` : ''}`);
  }
  console.log(`ORIENT17A arrival acceptance: ${res.pass} pass, ${res.fail} fail`);
  process.exit(res.fail ? 1 : 0);
}
