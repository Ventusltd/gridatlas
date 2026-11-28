import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as maths from '../../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import * as compass from '../../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs';
import {createGateHandoff} from './handoff.mjs';
import {pilot} from './pilot/plan.mjs';

const road = JSON.parse(readFileSync(new URL('./pilot/road.json', import.meta.url)));
const gate = pilot.gate.centre;
const point = (east, north) => [gate[0] + east / 111319.49 / Math.cos(gate[1] * Math.PI / 180),
  gate[1] + north / 111319.49];
const fix = (east, north, accuracyM, timestampMs) => {
  const [longitude, latitude] = point(east, north);
  return {longitude, latitude, accuracyM, timestampMs};
};
function session(plan = pilot, saved = road) {
  const walk = createGateHandoff(plan, maths, compass);
  const available = walk.setRoad(saved);
  let time = 1000;
  const step = (east, north, accuracy = 4) => {
    time += 1000;
    return walk.locate(fix(east, north, accuracy, time), time);
  };
  return {walk, step, available};
}

test('locally routed approach ends at the selected roadside and preserves the bent driving distance', () => {
  const {step, available} = session();
  assert.equal(available, true);
  const start = step(-60, -8);
  assert.equal(start.leg, 'road');
  assert.equal(start.target, 'Pilot gate');
  assert.equal(Math.round(start.roadRemainingM), 63);
  assert.equal(Math.round(start.fieldLengthM), 60);
  assert.ok(start.roadLengthM > maths.distanceKm(...pilot.roadStart, ...pilot.gate.roadside) * 1000 + 2);
});

test('the 8 m pass at ±4 m stays on the road before, alongside and after the entrance', () => {
  const {step} = session();
  for (const east of [-20, -8, 0, 8, 20]) {
    const r = step(east, -8);
    assert.equal(r.leg, 'road');
    assert.equal(r.target, 'Pilot gate');
    if (east === 0) { assert.equal(r.nearby, true); assert.equal(Math.round(r.gateDistanceM), 8); }
  }
});

test('a fresh roadside, opening and onwards sequence switches once and follows the original field pins', () => {
  const {step, walk} = session();
  assert.equal(step(0, -12).leg, 'road');
  assert.equal(step(0, 0).leg, 'road');
  const r = step(0, 12);
  assert.equal(r.enteredBy, 'crossing');
  assert.equal(r.target, 'Turning pin');
  assert.equal(Math.round(r.remainingM), 48);
  assert.equal(walk.startField(), false);
  const detour = step(0, -4);
  assert.ok(detour.remainingM > r.remainingM);
  assert.equal(step(0, 30).target, 'Pilot asset');
  assert.equal(step(30, 30).status, 'complete');
});

test('a crossing wider than the known opening stays on road until manually started', () => {
  const {step, walk} = session();
  step(0, -12); step(0, 0, 9);
  const r = step(0, 12);
  assert.equal(r.leg, 'road');
  assert.equal(r.nearby, true);
  assert.equal(walk.startField(), true);
  assert.equal(step(0, 13).enteredBy, 'manual');
});

test('wrong-road and parallel crossings outside the agreed opening cannot qualify', () => {
  for (const path of [[[8,-12],[8,0],[8,12]], [[-12,6], [0,6], [12,6]], [[0,12],[0,0],[0,-12]],
    [[0,-12],[0,12]], [[0,-12],[14,0],[0,12]], [[0,-12],[0,0],[0,-12],[0,12]]]) {
    const {step} = session();
    for (const [east, north] of path) assert.equal(step(east, north).leg, 'road', JSON.stringify(path));
  }
});

test('stale, weak, missing, out-of-order, duplicate and gapped observations cannot complete a crossing', () => {
  const invalid = [
    [fix(0,0,4,2000), 13000], [fix(0,0,75,2000), 2000], [null, 2000],
    [fix(0,0,4,999), 2000], [fix(0,0,4,1000), 1000], [fix(0,0,4,14000), 2000],
    [fix(0,0,4,8000), 8000],
  ];
  for (const [sample, now] of invalid) {
    const {walk} = session();
    walk.locate(fix(0,-12,4,1000),1000);
    assert.equal(walk.locate(sample, now).leg, 'road');
    const end = Math.max(now, 2000) + 1000;
    assert.equal(walk.locate(fix(0,12,4,end),end).leg, 'road');
  }
  const {step} = session();
  step(0, -12);
  const r = step(0, -8, 75);
  assert.equal(r.quality, 'poor');
  assert.equal(r.nearby, true);
  assert.equal(r.roadRemainingM, null);
});

test('an uncertain pass can recover using a later fresh sequence back through the agreed opening', () => {
  const {step} = session();
  step(0,-12); step(0,0,75); assert.equal(step(0,12).leg,'road');
  step(0,-12); step(0,0); assert.equal(step(0,12).enteredBy,'crossing');
});

test('without an oriented opening only deliberate field start is possible', () => {
  const plan = structuredClone(pilot);
  delete plan.gate.fieldSide;
  delete plan.gate.widthM;
  const {step, walk} = session(plan);
  step(0,-12); step(0,0); assert.equal(step(0,12).leg,'road');
  assert.equal(walk.startField(),true);
});

test('a locked entrance or unconfirmed choice between two gates cannot start a field leg', () => {
  for (const gate of [{...pilot.gate,locked:true}, {...pilot.gate,agreed:false}]) {
    const {step, walk} = session({...pilot,gate});
    step(0,-12); step(0,0); assert.equal(step(0,12).leg,'road');
    assert.equal(walk.startField(),false);
  }
});

test('wrong endpoint, other gate, disconnected track and missing road preserve the field-only plan', () => {
  const wrong = structuredClone(road);
  wrong.response.routes[0].geometry.coordinates[wrong.response.routes[0].geometry.coordinates.length - 1] = point(0,6);
  const wrongSnap = structuredClone(road);
  wrongSnap.response.waypoints[1].location = point(0,6);
  for (const saved of [null, {...road,gateId:'other'}, wrong, wrongSnap, {response:{code:'NoRoute'}}]) {
    const {step,walk,available} = session(pilot,saved);
    assert.equal(available,false);
    step(0,-12); step(0,0); assert.equal(step(0,12).leg,'road');
    assert.equal(walk.startField(),true);
    assert.equal(step(0,30).target,'Pilot asset');
  }
});

test('restart discards an incomplete crossing and any prior field arrival', () => {
  const {step,walk} = session();
  step(0,-12); step(0,0); walk.restart();
  assert.equal(step(0,12).leg,'road');
  assert.equal(walk.startField(),true);
  step(0,30); assert.equal(step(30,30).status,'complete');
  walk.restart();
  assert.equal(step(30,30).leg,'road');
});
