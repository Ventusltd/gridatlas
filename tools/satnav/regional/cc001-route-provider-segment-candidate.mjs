// SPDX-License-Identifier: Apache-2.0
import {buildRoutingGraph, routeCandidate} from '../../vedic/snapshot-routing.mjs';
import {walkingJunctionInstructions} from './cc001-junction-instruction-testcode03.mjs';
import {initialBearingDeg} from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import {snapWalkingSegment, attachWalkingEndpoints} from './cc001-walking-segment-snap.mjs';
import {tileCover} from '../../vedic/regional-core.mjs';

const PITCH = 2048;
const LOCAL_PADDING = 128;
const KINDS = ['nodes', 'ways', 'relations'];
const MAX_RECORDS = 60000;
const EXPANDABLE = new Set([
  'unresolved-topology', 'ambiguous-or-identical-snap', 'origin-no-eligible-segment-within-10m', 'target-no-eligible-segment-within-10m', 'origin-ambiguous-segment-snap', 'target-ambiguous-segment-snap', 'no-connection-in-snapshot', 'route-exits-admitted-cells',
]);
const ATTRIBUTION = 'OpenStreetMap contributors · ODbL 1.0';
const key = ({i, j}) => i + '/' + j;
const metres = point => point.map(value => Math.round(value * 1000) / 1000);
const validPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const validWgs84 = point => validPoint(point) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;

export function kuiperFetchOrder(cells, center) {
  // Kuiper's uint32 Fibonacci phase and Vogel radius order the exact VEDIC cell set.
  // Source: Ventusltd/kuiper-belt index.html at b243e38d4964557458fcaf636fd8d49c799f91a6.
  const candidates = [...cells].sort((a, b) => a.i - b.i || a.j - b.j);
  const relative = cell => [(cell.i + 0.5) * PITCH - center[0], (cell.j + 0.5) * PITCH - center[1]];
  const reach = Math.max(0, ...candidates.map(cell => Math.hypot(...relative(cell))));
  const radiusScale = reach / Math.sqrt(candidates.length || 1);
  const ordered = [];
  while (candidates.length) {
    const k = ordered.length;
    const phase = Math.imul(k >>> 0, 2654435769) >>> 0;
    const theta = 2 * Math.PI * phase / 4294967296;
    const radius = k === 0 ? 0 : Math.sqrt(k + 0.5) * radiusScale;
    const target = [Math.cos(theta) * radius, Math.sin(theta) * radius];
    let closestIndex = 0;
    let closestDistance = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      const [x, y] = relative(candidates[i]);
      const distance = (x - target[0]) ** 2 + (y - target[1]) ** 2;
      if (distance < closestDistance) {
        closestIndex = i;
        closestDistance = distance;
      }
    }
    ordered.push(candidates.splice(closestIndex, 1)[0]);
  }
  return ordered;
}

function snap(graph, location, maths) {
  let best;
  let secondDistance = Infinity;
  for (const id of graph.active) {
    const node = graph.sourceVertices.get(id);
    const point = [node.lon, node.lat];
    const distance = maths.distanceKm(...location, ...point) * 1000;
    if (!Number.isFinite(distance) || distance > 10) continue;
    if (!best || distance < best.distance) {
      secondDistance = best?.distance ?? Infinity;
      best = {id, point, distance};
    } else {
      secondDistance = Math.min(secondDistance, distance);
    }
  }
  return best && secondDistance - best.distance > 3 ? best : null;
}

export function createCc001RouteProvider({federation, maths, project}) {
  if (typeof federation?.planWindow !== 'function' || typeof federation?.readCells !== 'function' ||
      typeof maths?.distanceKm !== 'function' || typeof project !== 'function') {
    throw new TypeError('CC-001 requires a verified federation, geodesy and a projected CRS adapter');
  }
  let active = null;
  return async function route(req) {
    active?.abort();
    const request = new AbortController();
    active = request;
    const signal = req.signal ? AbortSignal.any([req.signal, request.signal]) : request.signal;
    const fail = reason => ({terminal: true, reason});
    const {crs, mode, objective, origin, target, requestId, revision} = req;
    try {
      if (signal.aborted) return fail('cancelled');
      if (!['walking', 'driving'].includes(mode) || !['shortest', 'fastest'].includes(objective) ||
          mode === 'walking' && objective !== 'shortest') return fail('unsupported-objective');
      if (!['EPSG:27700', 'EPSG:2157'].includes(crs) || !validWgs84(origin) || !validWgs84(target)) {
        return fail('unsupported-position');
      }

      const fromXY = project(crs, origin);
      const toXY = project(crs, target);
      if (!validPoint(fromXY) || !validPoint(toXY)) return fail('outside-projected-coverage');
      const center = metres(fromXY.map((x, i) => (x + toXY[i]) / 2));
      const span = Math.max(...fromXY.map((x, i) => Math.abs(x - toXY[i])));
      const expandedWidth = Math.ceil(span + 2 * PITCH);
      if (expandedWidth > 30000) return fail('route-window-budget');
      const local = await routeWindow(Math.ceil(span + 2 * LOCAL_PADDING), center, fromXY, toXY);
      if (signal.aborted) return fail('cancelled');
      return EXPANDABLE.has(local.reason) ? await routeWindow(expandedWidth, center, fromXY, toXY) : local;
    } catch (error) {
      if (signal.aborted || error?.name === 'AbortError') return fail('cancelled');
      throw error;
    } finally {
      if (active === request) active = null;
    }

    async function routeWindow(width, center, fromXY, toXY) {
      const plan = await federation.planWindow({crs, center, width, signal});
      const records = Object.fromEntries(KINDS.map(kind => [kind, new Map()]));
      const admitted = new Set();
      let decoded = 0;
      for await (const cell of federation.readCells(plan, {signal, order: cells => kuiperFetchOrder(cells, fromXY)})) {
        if (signal.aborted) return fail('cancelled');
        if (admitted.has(key(cell))) throw new Error('duplicate CC-001 cell');
        admitted.add(key(cell));
        for (const row of cell.records) {
          if (++decoded > MAX_RECORDS) return fail('route-record-budget');
          const population = records[row.record_type];
          if (!population) throw new Error('unknown CC-001 record type');
          const existing = population.get(row.osm_id);
          if (existing !== undefined && existing !== row.record_json) throw new Error('conflicting CC-001 record bytes');
          if (existing === undefined) population.set(row.osm_id, row.record_json);
        }
      }
      if (!admitted.size) return fail('outside-indexed-coverage');
      const endpoints = [fromXY, toXY].map(point => key({i: Math.floor(point[0] / PITCH), j: Math.floor(point[1] / PITCH)}));
      if (endpoints.some(id => !admitted.has(id))) return fail('endpoint-cell-not-indexed');
      const source = Object.fromEntries(KINDS.map(kind => [
        kind, Array.from(records[kind], ([id, json]) => {
          const record = JSON.parse(json);
          if (record?.id !== id) throw new Error('CC-001 canonical record ID mismatch');
          return record;
        }),
      ]));
      let graph = buildRoutingGraph(source, mode);
      if (graph.issues.length) return fail('unresolved-topology');
      let from, to;
      if (mode === 'walking') {
        const localProject = point => project(crs, point);
        const a = snapWalkingSegment(graph, origin, maths, localProject);
        if (a.reason) return fail('origin-' + a.reason);
        const b = snapWalkingSegment(graph, target, maths, localProject);
        if (b.reason) return fail('target-' + b.reason);
        const attached = attachWalkingEndpoints(graph, a, b);
        if (attached.reason) return fail(attached.reason);
        graph = attached.graph;
        from = {id: attached.start, point: a.point};
        to = {id: attached.end, point: b.point};
      } else {
        from = snap(graph, origin, maths);
        to = snap(graph, target, maths);
        if (!from || !to || from.id === to.id) return fail('ambiguous-or-identical-snap');
      }
      const result = routeCandidate(graph, from.id, to.id, objective === 'fastest' ? 'estimated-fastest' : 'shortest', {maxStates: 20000});
      if (result.status !== 'candidate' || !result.edges.length || result.edges.length > 2000) {
        return fail(result.reason ?? 'route-segment-budget');
      }
      const edges = new Map(graph.edges.map(edge => [edge.id, edge]));
      const coordinates = [from.point];
      const half = width / 2;
      const inWindow = point => validPoint(point) && point.every((value, i) => Math.abs(value - center[i]) <= half);
      let prevXY = project(crs, from.point);
      let at = from.id;
      let last = null;
      for (const id of result.edges) {
        const edge = edges.get(id);
        if (!edge || edge.from !== at || last !== null && !graph.turnAllowed(last, id)) {
          return fail('invalid-route-chain');
        }
        const {lon, lat} = graph.sourceVertices.get(edge.to);
        const point = [lon, lat];
        const xy = project(crs, point);
        if (!inWindow(prevXY) || !inWindow(xy)) return fail('route-exits-admitted-cells');
        const crossed = tileCover([metres(prevXY), metres(xy)], {pitch: PITCH, maxTiles: 256});
        if (crossed.some(cell => !admitted.has(key(cell)))) return fail('route-exits-admitted-cells');
        if (crossed.some(({i, j}) => federation.isQuarantinedCell?.(crs, i, j))) return fail('known-quarantine');
        coordinates.push(point);
        prevXY = xy;
        at = edge.to;
        last = id;
      }
      if (at !== to.id || signal.aborted) return fail('stale-or-invalid-endpoint');
      return {
        eligible: true, requestId, revision, graphRevision: federation.revision, generation: federation.generation, crs, mode, objective,
        geometry: {type: 'LineString', coordinates}, distanceMm: result.distanceMm, estimatedMs: result.estimatedMs,
        maneuvers: walkingJunctionInstructions(graph, result.edges, {initialBearingDeg}),
        source: ATTRIBUTION, accessVerified: false, coverageVerified: false, objectiveVerified: false, liveTraffic: false,
      };
    }
  };
}
