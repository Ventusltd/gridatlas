import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as maths from '../../../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import * as compass from '../../../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs';
import {createPedestrianRouter} from '../../council/council-router.mjs';
import {prepareGateJob} from './plan.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const job = read('./south-meadow-fictional.json');
const open = (doc = job) => prepareGateJob(doc, maths, compass);

for (const [field, change, message] of [
  ['entrance', j => delete j.gate, /agreed entrance/],
  ['opening', j => delete j.gate.widthM, /measured opening width/],
  ['roadside', j => delete j.gate.roadside, /roadside arrival/],
  ['field side', j => j.gate.fieldSide = j.gate.centre, /inside Meadow Gate/],
  ['agreement', j => j.gate.agreed = false, /Confirm the agreed/],
  ['road start', j => delete j.roadStart, /start of the saved/],
  ['saved road', j => delete j.savedRoad, /Missing saved driving/],
  ['pins', j => j.fieldPins = [], /ordered field pins/],
  ['pin coordinates', j => j.fieldPins[0].coordinate = [null, 3], /field pin 1/],
  ['duplicate pin', j => j.fieldPins[0].id = j.fieldPins[1].id, /unique reference/],
  ['destination', j => j.fieldPins.reverse(), /last field pin/],
]) {
  test('identifies incomplete ' + field, () => {
    const copy = structuredClone(job);
    change(copy);
    assert.throws(() => open(copy), message);
  });
}

for (const [why, change] of [
  ['unavailable', j => j.savedRoad = null],
  ['external URL', j => j.savedRoad = 'https://example.invalid/road.json'],
  ['another gate', j => j.savedRoad.gateId = 'other'],
  ['wrong road end', j => j.savedRoad.response.routes[0].geometry.coordinates[3] = j.gate.fieldSide],
  ['wrong side of the boundary', j => j.gate.fieldSide = j.gate.roadside],
]) {
  test(why + ' road preserves the named field job', () => {
    const copy = structuredClone(job);
    change(copy);
    const {model, geometry, warning} = open(copy);
    assert.match(warning, /Meadow Gate/);
    assert.equal(geometry, null);
    assert.equal(model.locate(null).roadAvailable, false);
    assert.equal(model.startField(), true);
    assert.equal(model.locate(null).target, 'Willow turn');
  });
}

test('opposite-side job keeps both distances, targets and switch reasons', () => {
  const {model, warning} = open();
  assert.equal(warning, '');
  let time = 1000;
  function step(coordinates, accuracyM = 3) {
    time += 1000;
    const [longitude, latitude] = coordinates;
    return model.locate({longitude, latitude, accuracyM, timestampMs:time}, time);
  }
  const gate = job.gate;
  const beside = step(gate.roadside);
  assert.equal(beside.target, 'Meadow Gate');
  assert.equal(Math.round(beside.roadRemainingM), 0);
  assert.equal(Math.round(beside.gateDistanceM), 8);
  assert.equal(step([gate.roadside[0] + .0002, gate.roadside[1]]).leg, 'road');
  model.restart();
  step(gate.roadside);
  step(gate.centre, 9);
  assert.equal(step(gate.fieldSide).leg, 'road');
  model.restart();
  step(gate.roadside);
  step(gate.centre);
  const crossed = step(gate.fieldSide);
  assert.equal(crossed.enteredBy, 'crossing');
  assert.equal(crossed.target, 'Willow turn');
  assert.equal(step(job.fieldPins[0].coordinate).target, 'Meadow pump');
  assert.equal(step(job.fieldPins[1].coordinate).status, 'complete');
});

test('BCC/21 still follows three connected sections and London is outside coverage', () => {
  const bristol = read('../../council/bristol-footpaths.geojson');
  const route = createPedestrianRouter({bristol}, maths);
  const coords = code => bristol.features.find(f => f.properties.ROUTE_CODE === code).geometry.coordinates;
  const start = coords('BCC/21/10')[0], end = coords('BCC/21/30').at(-1);
  const result = route(start, end);
  assert.equal(result.status, 'mapped');
  assert.ok(Math.abs(result.distanceM - 578) < 1, String(result.distanceM));
  assert.match(result.attribution, /Bristol City Council/);
  assert.equal(route(start, [-0.1276, 51.5072]).reason, 'outside-coverage');
});
