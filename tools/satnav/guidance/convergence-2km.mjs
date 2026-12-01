// SPDX-License-Identifier: Apache-2.0
// Direct navigation is not a pedestrian route or evidence of access.
export const MAX_DIRECT_LEG_M = 2000;
export const DIRECT_LEG_EPSILON_M = 0.000001;
export function classifyDirectLeg(maths, from, to) {
  const metres = maths.distanceKm(...from, ...to) * 1000;
  if (!Number.isFinite(metres) || metres < 0) throw new RangeError('Invalid direct leg');
  if (metres > MAX_DIRECT_LEG_M + DIRECT_LEG_EPSILON_M) return {metres, status:'over-limit'};
  if (Math.abs(from[0] - to[0]) > 180) return {metres, status:'antimeridian'};
  return {metres, status:metres === 0 ? 'coincident' : 'ok'};
}
// The existing route follower accepts at most 1000 m per segment. Use at
// most four geodesic subdivisions, not additional user-visible waypoints.
export function directLegGeometry(maths, from, to) {
  const leg = classifyDirectLeg(maths, from, to);
  if (leg.status !== 'ok') return null;
  const count = Math.ceil(leg.metres / 750);
  const bearing = maths.initialBearingDeg(...from, ...to);
  const coordinates = [[...from]];
  for (let i = 1; i < count; i++) {
    coordinates.push(maths.destinationPoint(...from, leg.metres / 1000 * i / count, bearing));
  }
  coordinates.push([...to]);
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i-1], b = coordinates[i];
    if (Math.abs(a[0]-b[0]) > 180 || maths.distanceKm(...a,...b) > 1) return null;
  }
  return {type:'LineString', coordinates};
}
// Only navigation-owned layers are moved. Do not mutate infrastructure
// visibility, source data, GPS, route state or map identity.
export function reconcileNavigationLayers(map, ids) {
  if (!ids.every(id => map.getLayer(id))) return false;
  for (const id of ids) {
    if (map.getLayoutProperty(id,'visibility') === 'none') map.setLayoutProperty(id,'visibility','visible');
  }
  const order = map.getStyle()?.layers?.map(layer => layer.id) ?? [];
  const tail = order.slice(-ids.length);
  if (ids.every((id,i) => tail[i] === id)) return false;
  for (const id of ids) map.moveLayer(id);
  return true;
}

// Asset transfers are deliberate, atomic and based on a fresh measured origin.
// Do not change the existing plan when a proposed destination is unsupported.
export function prepareAssetDestination(maths, fix, at, tracking, quality) {
  const valid = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  if (!valid(at)) return {ok:false, reason:'Invalid destination coordinates'};
  if (!tracking || quality !== 'usable' || !fix || !valid([fix.longitude,fix.latitude]))
    return {ok:false,reason:'Start GPS and wait for a fresh, accurate fix'};
  const from = [fix.longitude,fix.latitude];
  const leg = classifyDirectLeg(maths,from,at);
  if (leg.status !== 'ok') return {ok:false,reason:leg.status === 'over-limit'
    ? 'Direct leg exceeds 2 km; choose a nearer waypoint' : 'No supported direct leg',metres:leg.metres};
  return {ok:true,coordinates:[from,[...at]],metres:leg.metres};
}
// Read the existing Grid Engine payload and calculator; do not infer topology.
export function rankHigherVoltage(nodes, origin, distanceKm, minimumKv = 33, limit = 5) {
  if (!Array.isArray(nodes) || typeof distanceKm !== 'function') return [];
  const valid = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
    && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  if (!valid(origin)) return [];
  return nodes.flatMap(node => {
    if (!node || !valid(node.at)) return [];
    const kv = Array.isArray(node.kv) ? node.kv.filter(Number.isFinite) : [];
    if (!kv.some(v => v >= minimumKv)) return [];
    const km = distanceKm(...origin,...node.at);
    if (!Number.isFinite(km) || km <= 0) return [];
    return [{name:String(node.name || 'Unnamed mapped substation'),at:[...node.at],kv:Math.max(...kv),km}];
  }).sort((a,b)=>a.km-b.km || a.name.localeCompare(b.name)).slice(0,limit);
}
