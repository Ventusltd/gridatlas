// SPDX-License-Identifier: Apache-2.0
// V9.221 successor of orient17a-v9212-ordered.mjs: adds rebase(deltaMs) so the
// epoch-domain watermarks follow a backward wall-clock step detected in locate().
import {createRouteFollower} from '../line/route-follower.mjs';
import {createWallDomain} from '../gps/kuiper-v9221-wall-domain.mjs';

import {geometry,createArrival} from '../orientation/orient17a-v9212-navigation.mjs';
const MAX_PINS = 20_000;
const ARRIVAL_RADIUS_M = 15;
import {classifyDirectLeg, directLegGeometry, MAX_DEVIATION_LEG_M} from './convergence-unlimited.mjs';

function copyPin(pin, ids) {
  const at = pin?.coordinate;
  if (typeof pin?.id !== 'string' || !pin.id || ids.has(pin.id)) {
    throw new RangeError('Waypoints need unique IDs');
  }
  if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)
      || Math.abs(at[0]) > 180 || Math.abs(at[1]) > 90) {
    throw new RangeError('Expected WGS84 [longitude, latitude]');
  }
  ids.add(pin.id);
  return {id: pin.id, coordinate: [...at]};
}

/** Takes the same maths and compass modules used by the SatNav GPS watch. */
export function createWaypointGuidance(maths, compass, {wallDomain=createWallDomain()}={}) {
  let route = [];
  let remainingFromPin = [];
  let next = 0;
  const proximity = createArrival();
  let routeKey = '';
  let notBefore = -Infinity;
  let lastSample = -Infinity;
  let followActiveLeg = null;
  let deviationLimit = null;

  function selectLeg() {
    followActiveLeg = null;
    deviationLimit = null;
    if (next === 0 || next >= route.length) return;
    const from = route[next - 1].coordinate;
    const to = route[next].coordinate;
    const leg = classifyDirectLeg(maths, from, to);
    if (leg.status === 'antimeridian') deviationLimit = 'antimeridian';
    else if (leg.metres > MAX_DEVIATION_LEG_M) deviationLimit = 'projection-unavailable';
    else if (leg.status === 'ok') {
      const geometry = directLegGeometry(maths, from, to);
      if (geometry) followActiveLeg = createRouteFollower(geometry, maths);
      else deviationLimit = 'geometry-unavailable';
    }
  }

  function resetEvidence() { proximity.reset(); }

  function rebase(deltaMs) {
    if (!Number.isFinite(deltaMs) || deltaMs === 0) return;
    notBefore += deltaMs; lastSample += deltaMs; proximity.reset();
  }

  function suspend(now = Date.now()) {
    resetEvidence();
    notBefore = Math.max(notBefore, now);
  }

  function setRoute(pins,now=Date.now()) {
    if (!Array.isArray(pins) || pins.length > MAX_PINS) throw new RangeError('Too many waypoints');
    const ids = new Set();
    const updated = Array.from(pins, pin => copyPin(pin, ids));
    const remaining = Array(updated.length).fill(0);
    for (let i = updated.length - 2; i >= 0; i--) {
      const metres = maths.distanceKm(...updated[i].coordinate, ...updated[i + 1].coordinate) * 1000;
      if (!Number.isFinite(metres)) throw new RangeError('Cannot measure this section');
      remaining[i] = remaining[i + 1] + metres;
    }
    // Preserve the visited prefix when editing points further along the route.
    let visited = 0;
    while (visited < next && visited < updated.length) {
      const old = route[visited], pin = updated[visited];
      if (old.id !== pin.id || !old.coordinate.every((value, i) => value === pin.coordinate[i])) break;
      visited++;
    }
    const nextKey = JSON.stringify(updated);
    if (routeKey !== nextKey) {proximity.reset();notBefore=now;routeKey=nextKey;}
    route = updated;
    remainingFromPin = remaining;
    next = visited;
    selectLeg();
  }

  function snapshot(status, quality) {
    const target = route.length >= 2 ? route[next] : null;
    return {
      status, quality, targetIndex: target ? next : null, targetId: target?.id ?? null,
      distanceM: null, bearingDeg: null, remainingM: status === 'complete' ? 0 : null,
      plannedM: remainingFromPin[0] ?? 0,
      offRoute: null, deviationAvailable: false, deviationLimit: null
    };
  }

  function locate(fix, now = Date.now()) {
    rebase(wallDomain.shift());
    const quality = compass.fixQuality(fix, now);
    if (route.length < 2) return snapshot('draft', quality);
    if (quality !== 'usable' || !fix || fix.accuracyM<=0 || fix.timestampMs<notBefore) {proximity.reset();return snapshot('waiting', quality);}
    if (next >= route.length) return snapshot('complete', quality);
    if (fix.timestampMs < lastSample) { proximity.reset(); return snapshot('waiting', 'out-of-order'); }

    const bearingToNext = () => geometry(fix, route[next].coordinate, now);
    let guidance = bearingToNext();
    // A single measured fix may visit one pin. A repaint can never visit another.
    const fresh = fix.timestampMs > lastSample;
    lastSample = fix.timestampMs;
    if (fresh && proximity.observe({fix,metrics:guidance,key:JSON.stringify([route[next].id,route[next].coordinate]),now})) {
      next++;
      proximity.reset();
      selectLeg();
      if (next >= route.length) return snapshot('complete', quality);
      guidance = bearingToNext();
    }
    if (!Number.isFinite(guidance?.distanceM)) return snapshot('waiting', 'unavailable');

    // Direct guidance remains available on long legs. The follower's bounded
    // active-leg projection supplies deviation only where supported.
    const projectionSafe = followActiveLeg
      && Math.abs(fix.longitude - route[next - 1].coordinate[0]) <= 180
      && Math.abs(fix.longitude - route[next].coordinate[0]) <= 180;
    const leg = projectionSafe ? followActiveLeg(fix, now) : null;
    return {
      ...snapshot('guiding', quality),
      distanceM: guidance.distanceM, bearingDeg: guidance.bearingDeg,
      remainingM: guidance.distanceM + remainingFromPin[next],
      offRoute: leg?.offRoute ?? null, deviationAvailable: leg?.status === 'ok',
      deviationLimit: followActiveLeg && !projectionSafe ? 'antimeridian' : deviationLimit
    };
  }

  return {setRoute, locate, suspend, resetEvidence, rebase};
}
