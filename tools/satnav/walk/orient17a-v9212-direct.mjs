import {createWaypointGuidance} from '../guidance/orient17a-v9212-ordered.mjs';
import {geometry,createArrival} from '../orientation/orient17a-v9212-navigation.mjs';

const samePin = (a, b) => a?.id === b?.id && a.coordinate.every((n, i) => n === b.coordinate[i]);

// FROM is a saved design point. Direct guidance starts at the live measured
// position and targets the first VIA or TO. The final return leg is explicit.
export function walkTargets(pins, from, loop) {
  const targets = from ? pins.slice(1) : pins.slice();
  if (loop && from && pins.length >= 3) targets.push({id:'return-' + pins[0].id,coordinate:from});
  return targets;
}

export function createDirectWalk(maths, compass) {
  let ordered = createWaypointGuidance(maths, compass);
  let targets = [], lastTimestamp = -Infinity, notBefore=-Infinity;
  const proximity=createArrival();
  function setTargets(next,now=Date.now()) {
    if (next.length === targets.length && next.every((pin, i) => samePin(pin, targets[i]))) return;
    const singleChanged = next.length === 1 || targets.length === 1;
    targets = next;
    if (singleChanged) {proximity.reset(); lastTimestamp = -Infinity; notBefore=now;}
    ordered.setRoute(targets,now);
  }
  function restart(now=Date.now()) {
    proximity.reset();
    notBefore=now;
    lastTimestamp = -Infinity;
    ordered = createWaypointGuidance(maths, compass);
    ordered.setRoute(targets,now);
  }
  function suspend(now = Date.now()) {
    proximity.reset();
    notBefore = Math.max(notBefore, now);
    ordered.suspend(now);
  }
  function locate(fix, now = Date.now()) {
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
