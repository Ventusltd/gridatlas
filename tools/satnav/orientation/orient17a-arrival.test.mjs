// SPDX-License-Identifier: Apache-2.0
// Run: node --test tools/satnav/orientation/orient17a-arrival.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createArrival } from './orient17a-arrival.mjs';
import { createArrival as pinned } from './orient17a-navigation.mjs';

const B = Date.UTC(2026, 11, 4, 12);
const feed = (make, times, { d = 2, acc = 3, key = 'p', target } = {}) => {
  const a = make(); return times.map(t => a.observe({ fix: { timestampMs: B + t, accuracyM: acc }, metrics: { distanceM: d }, key, target, now: B + t }));
};
const firstArrival = r => r.indexOf(true);

test('F5: steady spacing up to the 2.5 s gap limit arrives on the third fix', () => {
  for (const gap of [1000, 2000, 2250, 2251, 2300, 2500]) {
    const times = Array.from({ length: 6 }, (_, i) => i * gap);
    assert.equal(firstArrival(feed(createArrival, times)), 2, `fixed gap ${gap}`);
  }
  // The pinned version never arrives above 2250 ms: this documents the defect.
  assert.equal(firstArrival(feed(pinned, [0, 2300, 4600, 6900, 9200].map(t => t))), -1);
});

test('three fixes must span 2 s; duplicates never count; gaps and bad fixes reset', () => {
  assert.equal(firstArrival(feed(createArrival, [0, 750, 1500])), -1, 'span 1.5 s');
  assert.equal(firstArrival(feed(createArrival, [0, 1000, 1000, 2000])), 3, 'duplicate does not count');
  assert.equal(firstArrival(feed(createArrival, [0, 1000, 3600, 4600, 5600])), 4, 'gap 2.6 s resets');
  const a = createArrival(), o = (t, acc = 3) => a.observe({ fix: { timestampMs: B + t, accuracyM: acc }, metrics: { distanceM: 2 }, key: 'p', now: B + t });
  o(0); o(1000); assert.equal(o(1500, 20), false, 'poor fix'); o(2000); o(3000); assert.equal(o(4000), true, 'needs a fresh run of three');
});

test('out-of-order fix resets and cannot seed a new run', () => {
  const a = createArrival(), o = t => a.observe({ fix: { timestampMs: B + t, accuracyM: 3 }, metrics: { distanceM: 2 }, key: 'p', now: B + 10000 });
  o(0); o(1000); assert.equal(o(500), false); assert.equal(o(800), false, 'still below high water');
  o(2000); o(3000); assert.equal(o(4000), true);
});

test('F6: same id with a moved coordinate resets evidence', () => {
  const a = createArrival();
  const o = (t, target) => a.observe({ fix: { timestampMs: B + t, accuracyM: 3 }, metrics: { distanceM: 2 }, key: 'p', target, now: B + t });
  o(0, [0, 0]); o(1000, [0, 0]);
  assert.equal(o(2000, [0, 0.0000001]), false, 'moved pin');
  o(3000, [0, 0.0000001]); assert.equal(o(4000, [0, 0.0000001]), true);
});

test('F7: no wall-clock dependency — a past trace replays identically', () => {
  const past = Date.UTC(2020, 0, 1);
  const a = createArrival();
  const r = [0, 1000, 2000].map(t => a.observe({ fix: { timestampMs: past + t, accuracyM: 3 }, metrics: { distanceM: 2 }, key: 'p', now: past + t }));
  assert.deepEqual(r, [false, false, true]);
});

test('radius boundary, stale and future fixes, and a long stay stays confirmed', () => {
  assert.equal(firstArrival(feed(createArrival, [0, 1000, 2000], { d: 10, acc: 5 })), 2, 'exactly 15 m');
  assert.equal(firstArrival(feed(createArrival, [0, 1000, 2000], { d: 10.01, acc: 5 })), -1);
  const a = createArrival();
  assert.equal(a.observe({ fix: { timestampMs: B, accuracyM: 3 }, metrics: { distanceM: 2 }, key: 'p', now: B + 10001 }), false, 'stale');
  assert.equal(a.observe({ fix: { timestampMs: B + 1, accuracyM: 3 }, metrics: { distanceM: 2 }, key: 'p', now: B }), false, 'future');
  const long = feed(createArrival, Array.from({ length: 200 }, (_, i) => i * 1000));
  assert.ok(long.slice(2).every(Boolean), 'confirmed run is never un-confirmed by memory bounds');
});
