// Distance-only policy; never used for live position, routing or arrival.
// 3 m/s brisk walking + 1 m/s margin; 40 m/s road ceiling (144 km/h).
export const SPEED_LIMIT_MPS = Object.freeze({walking:4,driving:40});
export function classifyTrackFix({anchor,previous,fix,distanceKm,maxGapMs=10000,mode='walking'}) {
  const maxSpeed=SPEED_LIMIT_MPS[mode];
  if(!Number.isFinite(maxSpeed)||typeof distanceKm!=='function') throw new TypeError('INVALID_TRACK_POLICY');
  if(!anchor||!previous||fix.timestampMs-previous.timestampMs>maxGapMs) return {reason:'anchor',distanceM:0};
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
