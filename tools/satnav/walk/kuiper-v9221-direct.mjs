// V9.221 successor of kuiper-r03-direct.mjs: watermarks follow backward wall-clock steps.
import {createWaypointGuidance} from '../guidance/kuiper-v9221-ordered.mjs';
import {createWallDomain} from '../gps/kuiper-v9221-wall-domain.mjs';
import {geometry,createArrival} from '../orientation/orient17a-v9212-navigation.mjs';

// KUIPER-R03: isolate caller-owned coordinates and validate before committing a plan.
function snapshotPins(pins) {
  if (!Array.isArray(pins) || pins.length > 20000) throw new RangeError('Too many waypoints');
  const ids = new Set();
  return Array.from(pins, pin => {
    const p = pin?.coordinate;
    if (typeof pin?.id !== 'string' || !pin.id || ids.has(pin.id))
      throw new RangeError('Waypoints need unique IDs');
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite)
        || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)
      throw new RangeError('Expected WGS84 [longitude, latitude]');
    ids.add(pin.id);
    return {id:pin.id, coordinate:[...p]};
  });
}

const samePin = (a, b) => a?.id === b?.id && a.coordinate.every((n, i) => n === b.coordinate[i]);

// FROM is a saved design point. Direct guidance starts at the live measured
// position and targets the first VIA or TO. The final return leg is explicit.
export function walkTargets(pins, from, loop) {
  const targets = from ? pins.slice(1) : pins.slice();
  if (loop && from && pins.length >= 3) targets.push({id:'return-' + pins[0].id,coordinate:from});
  return targets;
}

export function createDirectWalk(maths, compass, {wallDomain=createWallDomain()}={}) {
  let ordered = createWaypointGuidance(maths, compass);
  let targets = [], lastTimestamp = -Infinity, notBefore=-Infinity;
  const proximity=createArrival();
  function setTargets(next,now=Date.now()) {
    next = snapshotPins(next);
    if (!Number.isFinite(now)) throw new RangeError('Invalid route clock');
    if (next.length === targets.length && next.every((pin, i) => samePin(pin, targets[i]))) return;
    const singleChanged = next.length === 1 || targets.length === 1;
    // Validate and install ordered state before publishing the direct snapshot.
    ordered.setRoute(next,now);
    targets = next;
    if (singleChanged) {proximity.reset(); lastTimestamp = -Infinity; notBefore=now;}
  }
  function restart(now=Date.now()) {
    if (!Number.isFinite(now)) throw new RangeError('Invalid route clock');
    proximity.reset();
    notBefore=now;
    lastTimestamp = -Infinity;
    ordered = createWaypointGuidance(maths, compass);
    ordered.setRoute(targets,now);
  }
  function suspend(now = Date.now()) {
    if (!Number.isFinite(now)) throw new RangeError('Invalid route clock');
    proximity.reset();
    notBefore = Math.max(notBefore, now);
    ordered.suspend(now);
  }
  function locate(fix, now = Date.now()) {
    const step = wallDomain.shift();
    if (step) {notBefore += step; lastTimestamp += step; proximity.reset();} // ordered guidance rebases its own watermarks
    if (!targets.length) return {status:'choose'};
    const quality = compass.fixQuality(fix, now);
    if (quality !== 'usable' || !fix || fix.accuracyM<=0 || fix.timestampMs<notBefore) {proximity.reset();ordered.resetEvidence();return {status:'waiting',quality};}
    if (targets.length > 1) {
      return ordered.locate(fix,now);
    }
    if (fix.timestampMs < lastTimestamp) { proximity.reset(); return {status:'waiting',quality:'out-of-order'}; }
    const metrics = geometry(fix,targets[0].coordinate,now);
    if (!Number.isFinite(metrics.distanceM)) {proximity.reset();return {status:'waiting'};}
    const arrived=proximity.observe({fix,metrics,key:JSON.stringify([targets[0].id,targets[0].coordinate]),now});
    lastTimestamp = fix.timestampMs;
    return arrived ? {status:'complete'} : {status:'guiding', targetIndex:0,
      distanceM:metrics.distanceM,remainingM:metrics.distanceM,bearingDeg:metrics.bearingDeg};
  }
  return {setTargets,restart,locate,suspend};
}
