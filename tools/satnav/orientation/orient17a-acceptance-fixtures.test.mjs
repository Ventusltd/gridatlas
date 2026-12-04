// ORIENT-17A acceptance: run independent fixtures against both implementations.
//
// Asserted: fixture self-consistency, plus a regression guard on this tree.
// Cross-tree runs (e.g. ChatGPT's V9.211 head) go through
// orient17a-acceptance-run.mjs --target <dir>, where any mismatch fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CASES, CONDITION_THRESHOLD, deviceToEarth, geometricHeading, matMul, norm, toEvent, wrapDiff,
} from './orient17a-acceptance-fixtures.mjs';
import { fileURLToPath } from 'node:url';
import { run } from './orient17a-pose-acceptance.mjs';

const TOL = 1e-6;
const T0 = 1_700_000_000_000;

const IMPLEMENTATIONS = [
  { name: 'gridatlas heading.mjs deviceHeading', short: 'heading.mjs',
    run: c => deviceHeading(toEvent(c.inputs), c.inputs.screenAngle)?.degrees ?? null },
  { name: 'cg V9.211 eligibleObservation', short: 'V9.211',
    run: c => eligibleObservation(toEvent(c.inputs), c.inputs.screenAngle, T0)?.degrees ?? null },
];

function classify(expected, actual) {
  if (expected === null) return actual === null ? 'PASS' : 'SAFETY-MISMATCH';
  if (actual === null) return 'MISMATCH-SUPPRESSED';
  return Math.abs(wrapDiff(actual, expected)) <= TOL ? 'PASS' : 'MISMATCH';
}

const fmt = v => (v === null ? 'null' : v.toFixed(6));
const pad = (s, n) => String(s).padEnd(n);

// Fixture self-consistency: proves the independent model, not the code under test.
test('fixtures: rotation matrices are orthonormal with det +1', () => {
  for (const [a, b, g] of [[0, 0, 0], [37, 30, -20], [200, 100, 45], [359, -100, 89]]) {
    const R = deviceToEarth(a, b, g);
    const Rt = R[0].map((_, j) => R.map(row => row[j]));
    const I = matMul(R, Rt);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(I[i][j] - (i === j ? 1 : 0)) < 1e-12);
    const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) +
      R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
    assert.ok(Math.abs(det - 1) < 1e-12);
  }
});

test('fixtures: W3C alpha convention (alpha=90 flat -> top edge points west)', () => {
  const top = deviceToEarth(90, 0, 0).map(row => row[1]);
  assert.ok(Math.abs(top[0] + 1) < 1e-12 && Math.abs(top[1]) < 1e-12);
});

test('fixtures: flat-phone anchors', () => {
  const g = (h, a) => geometricHeading({ webkitCompassHeading: h, beta: 0, gamma: 0, screenAngle: a }).bearing;
  assert.ok(Math.abs(wrapDiff(g(350, 0), 350)) < 1e-9);
  assert.ok(Math.abs(wrapDiff(g(350, 90), 80)) < 1e-9);
  assert.ok(Math.abs(wrapDiff(g(350, 180), 170)) < 1e-9);
  assert.ok(Math.abs(wrapDiff(g(350, 270), 260)) < 1e-9);
});

test('fixtures: top edge bearing reproduces H; flags behave', () => {
  for (const c of CASES) {
    const g = geometricHeading(c.inputs);
    if (g.referenceMagnitude > 1e-9) assert.ok(Math.abs(wrapDiff(g.topBearing, c.inputs.webkitCompassHeading)) < 1e-9, c.id);
    assert.equal(c.mathematicallyDefined, c.horizontalMagnitude >= CONDITION_THRESHOLD, c.id);
    if (Math.abs(c.inputs.beta) >= 90) { assert.equal(c.physicallyDocumented, false, c.id); assert.equal(c.expected, null, c.id); }
    if (c.expected !== null) assert.ok(c.mathematicallyDefined && c.physicallyDocumented, c.id);
  }
  const ids = CASES.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  for (const id of ['pitch/beta89.9-angle0-H200', 'pitch/beta85-angle0-H200']) {
    assert.equal(CASES.find(c => c.id === id).mathematicallyDefined, false, `${id} singular in portrait`);
  }
});


// This tree's runtime path is the pinned heading.mjs (no V9.211 gate here).
// KNOWN DEFECT in pinned heading.mjs: it emits values past vertical
// (|beta| >= 90) via its cos(beta)<0 180-degree flip. The exact set is pinned
// here so any change in either direction is noticed; it is not hidden.
const KNOWN_UNSAFE = 15;
test('this tree: numeric agreement everywhere a heading is expected; known unsafe set unchanged', async () => {
  const r = await run(fileURLToPath(new URL('../../../', import.meta.url)));
  const bad = r.cases.filter(c => !c.pass);
  const unsafe = bad.filter(c => c.expected === null);
  const numeric = bad.filter(c => c.expected !== null);
  assert.equal(numeric.length, 0, JSON.stringify(numeric));
  assert.ok(unsafe.every(c => /beta(100|135|-100)/.test(c.id)), JSON.stringify(unsafe.map(c => c.id)));
  assert.equal(unsafe.length, KNOWN_UNSAFE, 'known heading.mjs past-vertical set changed: ' + unsafe.map(c => c.id).join(', '));
});
