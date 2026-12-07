// Distance-only policy; never used for live position, routing or arrival.
// Provisional engineering ceilings; accuracy radii are a heuristic envelope.
export const SPEED_LIMIT_MPS = Object.freeze({walking:4,driving:40});
function validFix(f) {
  return !!f && [f.longitude,f.latitude,f.accuracyM,f.timestampMs].every(Number.isFinite)
    && Math.abs(f.longitude)<=180 && Math.abs(f.latitude)<=90 && f.accuracyM>=0;
}
// Anchor = last recorded point; previous = last plausible observation.
// Caller owns wall-clock freshness, ordering across rejected observations and resets.
export function classifyTrackFix({anchor,previous,fix,distanceKm,maxGapMs=10000,mode='walking'}) {
  const maxSpeed=SPEED_LIMIT_MPS[mode];
  if(!Object.hasOwn(SPEED_LIMIT_MPS,mode)||typeof distanceKm!=='function'
    ||!Number.isFinite(maxGapMs)||maxGapMs<=0) throw new TypeError('INVALID_TRACK_POLICY');
  const invalid=()=>({reason:'invalid',distanceM:0});
  if(!validFix(fix)) return invalid();
  if(anchor==null&&previous==null) return {reason:'anchor',distanceM:0};
  if(!validFix(anchor)||!validFix(previous)||anchor.timestampMs>previous.timestampMs
    ||fix.timestampMs<=previous.timestampMs) return invalid();
  if(fix.timestampMs-previous.timestampMs>maxGapMs) return {reason:'anchor',distanceM:0};
  const separation=(a,b)=>distanceKm(a.longitude,a.latitude,b.longitude,b.latitude)*1000;
  const step=separation(previous,fix), dt=(fix.timestampMs-previous.timestampMs)/1000;
  const uncertainty=previous.accuracyM+fix.accuracyM;
  if(!Number.isFinite(step)||step<0||dt<=0) return {reason:'invalid',distanceM:0};
  if(Math.max(0,step-uncertainty)>maxSpeed*dt) return {reason:'teleport',distanceM:0};
  const displacement=separation(anchor,fix);
  if(!Number.isFinite(displacement)||displacement<0) return {reason:'invalid',distanceM:0};
  if(displacement<=anchor.accuracyM+fix.accuracyM) return {reason:'stationary',distanceM:0};
  return {reason:'movement',distanceM:displacement};
}
