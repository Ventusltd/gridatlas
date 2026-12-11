import assert from 'node:assert/strict';
import test from 'node:test';
import proj4 from 'proj4';
import {createCc001Projector} from './cc001-projector.mjs';
import {createCc001RouteProvider, kuiperFetchOrder} from './cc001-route-provider.mjs';
import {distanceKm} from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';

const cell = {i: 48, j: 48};
const origin = [-2, 51];
const target = [-1.998, 51];
const project = (_crs, [lon, lat]) => [100000 + (lon + 2) * 70000, 100000 + (lat - 51) * 110000];
const points = [
  {id: '1', lon: origin[0], lat: origin[1], tags: {}},
  {id: '2', lon: -1.999, lat: 51, tags: {}},
  {id: '3', lon: target[0], lat: target[1], tags: {}},
];
const row = (record, record_type) => ({osm_id: record.id, record_json: JSON.stringify(record), record_type});

function provider(tags = {highway: 'footway'}, options = {}) {
  const records = [
    ...points.map(node => row(node, 'nodes')),
    row({id: '100', nodes: ['1', '2', '3'], tags}, 'ways'),
    ...options.extra ?? [],
  ];
  const federation = {
    generation: 'cc001',
    revision: 'a'.repeat(64),
    isQuarantinedCell: () => Boolean(options.quarantine),
    async planWindow({width}) {
      options.widths?.push(width);
      return {cells: [cell]};
    },
    async *readCells(plan, {order, signal}) {
      if (options.wait) await options.wait(signal);
      for (const c of order(plan.cells)) yield {...c, records};
    },
  };
  return createCc001RouteProvider({federation, maths: {distanceKm}, project});
}
const req = {crs: 'EPSG:27700', origin, target, mode: 'walking', objective: 'shortest', requestId: 'request', revision: 1};

test('projection agrees with national producer controls in both CRSs', () => {
  const projector = createCc001Projector(proj4);
  const controls = [
    ['EPSG:27700', [-0.1278, 51.5074], [530028.746949, 180380.094251]],
    ['EPSG:2157', [-5.9301, 54.5973], [733751.158379, 874083.608366]],
  ];
  for (const [crs, position, expected] of controls) {
    const actual = projector(crs, position);
    assert.ok(Math.hypot(actual[0] - expected[0], actual[1] - expected[1]) < 0.05, actual.join(', '));
  }
});

test('Kuiper fetch order is a stable permutation and visits the origin cell first', () => {
  const cells = Array.from({length: 15}, (_, i) => ({i: i % 5, j: Math.floor(i / 5)}));
  const order = kuiperFetchOrder(cells, [5120, 3072]);
  assert.deepEqual(order[0], {i: 2, j: 1});
  assert.deepEqual(new Set(order), new Set(cells));
  assert.deepEqual(order, kuiperFetchOrder([...cells].reverse(), [5120, 3072]));
});

test('routing reuses source node identity and complete original way order', async () => {
  const widths = [];
  const result = await provider(undefined, {widths})(req);
  assert.deepEqual(widths, [396]);
  assert.deepEqual(result.geometry.coordinates, points.map(n => [n.lon, n.lat]));
  assert.equal(result.eligible, true);
  assert.equal(result.coverageVerified, false);
  assert.equal(result.accessVerified, false);
  assert.equal(result.liveTraffic, false);
  assert.equal(result.requestId, req.requestId);
  assert.equal(result.graphRevision, 'a'.repeat(64));
  assert.equal(result.generation, 'cc001');
});

test('a route beyond the local window retries with the full cell margin', async () => {
  const widths = [];
  const detour = {id: '4', lon: -1.999, lat: 51.002, tags: {}};
  const source = provider({highway: 'footway', access: 'private'}, {widths, extra: [
    row(detour, 'nodes'),
    row({id: '101', nodes: ['1', '4', '3'], tags: {highway: 'footway'}}, 'ways'),
  ]});
  const result = await source(req);
  assert.deepEqual(widths, [396, 4236]);
  assert.deepEqual(result.geometry.coordinates, [origin, [detour.lon, detour.lat], target]);
});

test('duplicates agree byte for byte and restricted paths do not become routes', async () => {
  assert.equal((await provider({highway: 'footway', access: 'private'})(req)).terminal, true);
  assert.deepEqual(await provider(undefined, {quarantine: true})(req), {terminal: true, reason: 'known-quarantine'});
  const conflicting = row({...points[0], tags: {barrier: 'gate'}}, 'nodes');
  await assert.rejects(provider(undefined, {extra: [conflicting]})(req), /conflicting CC-001 record/);
});

test('a newer GPS request cancels stale work before it can produce a route', async () => {
  let notify;
  const started = new Promise(resolve => { notify = resolve; });
  let calls = 0;
  const route = provider(undefined, {wait: signal => {
    if (calls++) return;
    notify();
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once: true}));
  }});
  const stale = route(req);
  await started;
  const current = route({...req, revision: 2});
  assert.deepEqual(await stale, {terminal: true, reason: 'cancelled'});
  assert.equal((await current).revision, 2);
});
