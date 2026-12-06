// SPDX-License-Identifier: Apache-2.0
// HOMING-46: pure tests for tools/pilotnav/nav-bridge.mjs. Run: node tools/pilotnav/nav-bridge.test.mjs
import assert from 'node:assert/strict';
import { destinationHandle, navigateTo, LOCATION_ONLY } from './nav-bridge.mjs';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('PASS', name); };

function fakeSurvey({ refuse = null, loop = false } = {}) {
  const calls = [];
  return {
    calls,
    isClosedLoop: () => loop,
    transferSearchDestination(handle) { calls.push(handle); return refuse ? { ok: false, reason: refuse } : { ok: true }; },
  };
}

test('handle is [lon, lat] and labelled location only', () => {
  const h = destinationHandle(51.752, -1.2577, 'Oxford');
  assert.deepEqual([...h.at], [-1.2577, 51.752]);
  assert.equal(h.label, `Oxford (${LOCATION_ONLY})`);
  assert.ok(Object.isFrozen(h) && Object.isFrozen(h.at));
});
test('unlabelled handle uses the coordinates', () => {
  assert.equal(destinationHandle(51.5, -0.12).label, `51.50000, -0.12000 (${LOCATION_ONLY})`);
});
test('invalid coordinates give null, never a zero point', () => {
  for (const [lat, lon] of [[NaN, 0], [0, Infinity], [91, 0], [0, -181], ['51', 0], [null, 0], [undefined, undefined]])
    assert.equal(destinationHandle(lat, lon), null);
});
test('navigateTo hands exactly one handle to R02 and stores nothing', () => {
  const s = fakeSurvey();
  const r = navigateTo(s, { lat: 51.752, lon: -1.2577, label: 'Oxford' });
  assert.equal(r.ok, true);
  assert.equal(s.calls.length, 1);
  assert.deepEqual([...s.calls[0].at], [-1.2577, 51.752]);
});
test('R02 refusal reason is passed through verbatim', () => {
  const s = fakeSurvey({ refuse: 'Return to your own plan first' });
  assert.deepEqual(navigateTo(s, { lat: 51.7, lon: -1.2 }), { ok: false, reason: 'Return to your own plan first' });
});
test('invalid input never reaches R02', () => {
  const s = fakeSurvey();
  assert.equal(navigateTo(s, { lat: 'x', lon: 0 }).ok, false);
  assert.equal(s.calls.length, 0);
});
test('missing SatNav is reported, not thrown', () => {
  assert.deepEqual(navigateTo(null, { lat: 1, lon: 1 }), { ok: false, reason: 'SatNav is still loading' });
});
test('a throwing R02 is reported, not rethrown', () => {
  const s = { transferSearchDestination() { throw new Error('boom'); } };
  assert.deepEqual(navigateTo(s, { lat: 1, lon: 1 }), { ok: false, reason: 'boom' });
});
test('loop setting is reported unchanged by the bridge', () => {
  const r = navigateTo(fakeSurvey({ loop: true }), { lat: 51.7, lon: -1.2 });
  assert.equal(r.loopBefore, true);
  assert.equal(r.loopAfter, true);
});
test('phone: Pilot sheet closes after success only', () => {
  let closed = 0;
  const view = { isOpen: () => true, close: () => { closed++; } };
  navigateTo(fakeSurvey(), { lat: 51.7, lon: -1.2 }, { view, narrow: true });
  assert.equal(closed, 1);
  navigateTo(fakeSurvey({ refuse: 'no' }), { lat: 51.7, lon: -1.2 }, { view, narrow: true });
  assert.equal(closed, 1);
  navigateTo(fakeSurvey(), { lat: 51.7, lon: -1.2 }, { view, narrow: false });
  assert.equal(closed, 1);
});
console.log(`nav-bridge: ${passed} passed`);
