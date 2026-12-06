// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (YAWRATE-29): Pilot flight behaviours as MapLibre camera poses. Pure: no DOM, no map.
//
// ported_from:
//   Ventusltd/cosmic@36b7d03197726a5393dd8b52fcff8a771fe6cd8e tools/explore/theme/pilot.js
//     :92        FAST levels 140 / 400 / 1000 / 2500 m/s
//     :254-286   flyTo plan: FAST arc when 'auto' and > 5 km (true: > 0.5 km), duration 3 + 2.2 log2(km),
//                peak min(12 km, 400 m + 60 m/km) above the higher end, short hop clamp(2.2 + 0.6 km, 2.2, 5) s
//     :329-333   setFast; :685-708 cruise speed easing and the FAST altitude floor (speed x 2.5 s)
//   How it is mapped (CONTRACT.md section 0 and 4: "mapped to MapLibre flyTo speed/curve"): a flight is ONE MapLibre
//   flyTo (arc: Pilot's duration, Pilot's peak as flyTo's minZoom) or easeTo (short hop), so the map fires one
//   movestart/moveend pair, not one per frame. Pilot's canvas renderer, floating origin, terrain and the arc's
//   pitch/heading staging are NOT ported. "Altitude" is the MapLibre camera-to-centre distance (no DEM here).
//   The arrival heading is kept by default "so the ground does not spin under the viewer" (globalgrid2050@9a12d0e
//   site-world arrival.mjs, the rule Pilot's ease/turn came from).
// Reused unchanged (photon rule): GridAtlas tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29
//   grid-distance-maths geodesy.mjs (Apache-2.0; distanceKm, destinationPoint; R_ATLAS, the copy SatNav uses).

import { distanceKm, destinationPoint } from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';

export const FAST_MPS = Object.freeze([140, 400, 1000, 2500]);
export const DEFAULT_ARRIVAL_ZOOM = 15;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 6378137;   // the Web Mercator sphere MapLibre draws on
const TILE_PX = 512;
const FOV_HALF_TAN = 0.5 / 1.5;                          // MapLibre 3.6.2 default vertical field of view (36.87 deg)
const DEG = Math.PI / 180;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const norm360 = d => ((d % 360) + 360) % 360;
export const shortestDeg = (from, to) => { const d = norm360(to - from); return d > 180 ? d - 360 : d; };

// Camera-to-centre distance (m) <-> MapLibre zoom at a latitude, for a map `heightPx` CSS pixels tall.
export function altitudeForZoom(zoom, lat, heightPx) {
  return EARTH_CIRCUMFERENCE_M * Math.cos(lat * DEG) * (0.5 * heightPx / FOV_HALF_TAN) / (TILE_PX * 2 ** zoom);
}
export function zoomForAltitude(alt, lat, heightPx) {
  return Math.log2(EARTH_CIRCUMFERENCE_M * Math.cos(lat * DEG) * (0.5 * heightPx / FOV_HALF_TAN) / (TILE_PX * Math.max(1, alt)));
}

function valid(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;
}

// from: { lng, lat, zoom, bearing, pitch }; to: { lat, lon }; view: { heightPx, minZoom, maxZoom, maxPitch }.
// opts: { zoom, pitch, bearing, fast: 'auto' | true | false }. Returns a frozen plan; plan.camera goes to map[plan.method] unchanged.
export function planFlight(from, to, opts = {}, view = {}) {
  const lat = Number(to?.lat), lon = Number(to?.lon);
  if (!valid(lat, lon)) throw new Error('flyTo: bad coordinate');
  const H = view.heightPx > 0 ? view.heightPx : 844;
  const minZoom = Number.isFinite(view.minZoom) ? view.minZoom : 0;
  const maxZoom = Number.isFinite(view.maxZoom) ? view.maxZoom : 22;
  const maxPitch = Number.isFinite(view.maxPitch) ? view.maxPitch : 60;
  const km = distanceKm(from.lng, from.lat, lon, lat);
  const fast = opts.fast ?? 'auto';
  const arc = fast === true ? km > 0.5 : fast === false ? false : km > 5;
  const endZoom = clamp(Number.isFinite(opts.zoom) ? opts.zoom : Math.max(from.zoom, DEFAULT_ARRIVAL_ZOOM), minZoom, maxZoom);
  const endBearing = Number.isFinite(opts.bearing) ? norm360(opts.bearing) : norm360(from.bearing); // arrival.mjs: keep the heading
  const endPitch = clamp(Number.isFinite(opts.pitch) ? opts.pitch : from.pitch, 0, maxPitch);
  const seconds = arc ? 3 + 2.2 * Math.log2(Math.max(1, km)) : clamp(2.2 + km * 0.6, 2.2, 5);
  const toLng = Math.abs(lon - from.lng) <= 180 ? lon : lon + (lon < from.lng ? 360 : -360); // the short way round
  const fromAlt = altitudeForZoom(from.zoom, from.lat, H);
  const endAlt = altitudeForZoom(endZoom, lat, H);
  const peak = arc ? Math.min(12000, 400 + km * 60) : 0;
  const peakZoom = arc ? clamp(zoomForAltitude(Math.max(fromAlt, endAlt) + peak, (from.lat + lat) / 2, H), minZoom, Math.min(from.zoom, endZoom)) : null;
  const camera = { center: [toLng, lat], zoom: endZoom, bearing: from.bearing + shortestDeg(from.bearing, endBearing), pitch: endPitch, duration: Math.round(seconds * 1000) };
  if (arc) camera.minZoom = peakZoom;
  return Object.freeze({
    km, arc, seconds, peak, peakZoom, method: arc ? 'flyTo' : 'easeTo', camera: Object.freeze(camera),
    end: Object.freeze({ lng: lon, lat, zoom: endZoom, bearing: endBearing, pitch: endPitch }),
  });
}

// Manual flight and FAST cruise. state: { lng, lat, zoom, bearing, pitch, speed, cruise, fast, homeZoom, settle }.
// input: { turn: -1..1, thr: -1..1 }. view: { heightPx, minZoom, maxZoom }. Returns the next state.
export function cruiseStep(state, dt, input = {}, view = {}) {
  const H = view.heightPx > 0 ? view.heightPx : 844;
  const vmax = FAST_MPS[clamp(state.fast | 0, 0, 3)];
  let { speed, cruise, bearing, zoom, settle } = state;
  bearing = norm360(bearing + (input.turn || 0) * dt * 0.9 / DEG);
  if (input.thr) { speed = clamp(speed + input.thr * dt * Math.max(30, vmax * 0.25), 0, vmax); cruise = speed; }
  else {
    const df = cruise - speed, amax = 600 * dt;
    let dv = df * Math.min(1, dt * (state.fast || speed > 150 ? 1.1 : 1.5));
    if (Math.abs(dv) < 80 * dt) dv = clamp(df, -80 * dt, 80 * dt);
    speed += clamp(dv, -amax * 1.5, amax);
  }
  speed = clamp(speed, 0, FAST_MPS[3]);
  const [lng, lat] = speed > 0 ? destinationPoint(state.lng, state.lat, speed * dt / 1000, bearing) : [state.lng, state.lat];
  let alt = altitudeForZoom(zoom, lat, H);
  if (speed > 160) { const floor = speed * 2.5; if (alt < floor) alt += (floor - alt) * Math.min(1, dt * 0.8); settle = true; }
  else if (settle && Number.isFinite(state.homeZoom)) { // Pilot settles to 400 m; here, back to the zoom chosen before FAST
    const home = altitudeForZoom(state.homeZoom, lat, H);
    if (alt > home * 1.01) alt += (home - alt) * Math.min(1, dt * 0.5); else settle = false;
  }
  zoom = Math.min(Number.isFinite(view.maxZoom) ? view.maxZoom : 22, Math.max(Number.isFinite(view.minZoom) ? view.minZoom : 0, zoomForAltitude(alt, lat, H)));
  return { ...state, lng: ((lng + 540) % 360) - 180, lat: clamp(lat, -85, 85), zoom, bearing, speed, cruise, settle };
}

// FAST step (pilot.js:329-333): a level above 0 sets the cruise to that level's speed; 0 drops to at most 60 m/s.
export function applyFast(state, level) {
  const l = clamp(Math.round(Number(level) || 0), 0, 3);
  if (l > 0) return { ...state, fast: l, cruise: FAST_MPS[l], homeZoom: state.fast ? state.homeZoom : state.zoom, settle: false };
  return { ...state, fast: 0, cruise: Math.min(state.cruise, 60), settle: true };
}

// One steering leg: integrate cruiseStep at 1/30 s for `seconds`; the cartridge animates to the end pose with ONE
// linear easeTo, so a long FAST cruise fires a few moveend events per second instead of one per frame.
export function cruiseLeg(state, seconds, input = {}, view = {}) {
  let s = state;
  const n = Math.max(1, Math.round(seconds * 30));
  for (let i = 0; i < n; i++) s = cruiseStep(s, seconds / n, input, view);
  return s;
}
