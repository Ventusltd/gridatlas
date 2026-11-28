// Observations are held only for this page and included in an explicit survey export.
export function createGateLog(generation, userAgent, platform) {
  const plans = [], sessions = [], planIds = new Map();
  let session = null, lastFixTime = null, lastState = null, seenLeg = null;
  let count = 0, truncated = false;

  function append(event, data = {}) {
    if (!session) return;
    if (count >= 20000) { truncated = true; return; }
    session.events.push({timeMs:Date.now(), event, ...data});
    count++;
  }

  function start(plan, road, action) {
    if (count >= 20000) { truncated = true; return; }
    if (!planIds.has(plan)) {
      planIds.set(plan, plans.length);
      plans.push({gate:plan.gate, assetName:plan.assetName, roadStart:plan.roadStart, savedRoad:road,
        fieldPins:plan.fieldPins, synthetic:plan.synthetic === true || plan.source?.startsWith('Synthetic') === true});
    }
    session = {planIndex:planIds.get(plan), events:[]};
    sessions.push(session);
    lastFixTime = null;
    lastState = null;
    seenLeg = 'road';
    append(action, {source:'manual', leg:'road', target:plan.gate.name});
  }

  function observe(fix, result, assetName) {
    if (!session) return;
    const state = {
      leg:result.leg, target:result.status === 'complete' ? assetName : result.target ?? null,
      quality:result.quality, status:result.status ?? null, roadRemainingM:result.roadRemainingM ?? null,
      entranceDistanceM:result.gateDistanceM ?? null, fieldRemainingM:result.remainingM ?? null,
    };
    if (result.leg !== seenLeg) {
      seenLeg = result.leg;
      append('field-switch', {source:result.enteredBy === 'crossing' ? 'automatic' : 'manual',
        fixTimeMs:fix?.timestampMs ?? null, ...state});
    }
    // Rendering may run several times for one GPS observation.
    if (lastState && lastState.fix === fix && lastState.leg === result.leg) return;
    lastState = {fix, leg:result.leg};
    const time = fix?.timestampMs;
    const gapMs = Number.isFinite(time) && lastFixTime !== null ? time - lastFixTime : null;
    if (Number.isFinite(time)) lastFixTime = time;
    append('observation', {fixTimeMs:time ?? null, gapMs, measured:fix ? [fix.longitude, fix.latitude] : null,
      accuracyM:fix?.accuracyM ?? null, ...state});
  }

  function stop(reason) {
    append('end', {reason});
    session = null;
  }

  function snapshot(device, safariVersion) {
    if (!sessions.length) return null;
    const safari = /Version\/([\d.]+).*Safari\//.exec(userAgent);
    return {schema:'ventus.satnav.gate-evidence.v1', generation, device:device || platform || null,
      safariVersion:safariVersion || (safari && !/CriOS|FxiOS|EdgiOS/.test(userAgent) ? safari[1] : null),
      userAgent, planned:plans, walks:sessions, truncated};
  }
  return {start, observe, append, stop, snapshot, hasWalks:() => sessions.length > 0};
}
