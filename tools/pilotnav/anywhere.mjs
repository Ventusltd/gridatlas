// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (YAWRATE-29): fly to anywhere. Text -> a coordinate, or a hand-off to GridAtlas's own search.
//
// ported_from: Ventusltd/cosmic@36b7d03197726a5393dd8b52fcff8a771fe6cd8e tools/explore/theme/pilot-goto.js
//   (lat/lon and OS grid reference entry; "Location only, no asset identity claimed").
// Reused unchanged (photon rule), nothing re-implemented:
//   - GridAtlas tools/satnav/place.mjs parseDestination: validates decimal "lat, lon" and pasted SatNav links
//     (?latitude=&longitude= or ?to=lat,lon); the same rule SatNav applies to its own destinations.
//   - globalgrid2050@9a12d0e bng.mjs parseGridRef / bngToWgs84, vendored byte-identical (see vendor/README.md).
// Place names, postcodes and project names are NOT geocoded here. They go to the existing GridAtlas search
// (unified-native-gazetteer.js) so there is still one geocoder.

import { parseDestination } from '../satnav/place.mjs';
import { parseGridRef, bngToWgs84 } from './vendor/globalgrid2050-9a12d0e/bng.mjs';

export const GRID_CAVEAT = 'OS grid reference converted with the 7-parameter Helmert transform (about 3.5 m from OSTN15).';
export const LOCATION_ONLY = 'Location only: no asset identity is claimed for this point.';
const MERCATOR_LAT = 85;

const ok = (lat, lon, kind, label, note = LOCATION_ONLY) =>
  Math.abs(lat) > MERCATOR_LAT ? { ok: false, reason: 'The map cannot show latitudes beyond 85 degrees' }
    : { ok: true, lat, lon, kind, label, note };

function fromDestination(search) {
  const d = parseDestination(search); // throws on malformed input, returns null when absent
  if (!d) return null;
  const [lon, lat] = d.coordinates;
  return ok(lat, lon, 'latlon', d.name || `${lat.toFixed(5)}, ${lon.toFixed(5)}`);
}

// One axis in degrees-minutes-seconds or decimal with a hemisphere letter: 51°30'26"N, 0 7 39 W, 51.5072N.
const DMS = /^(\d{1,3}(?:\.\d+)?)(?:[°º\s]+(\d{1,2}(?:\.\d+)?))?(?:['′\s]+(\d{1,2}(?:\.\d+)?))?["″]?\s*([NSEW])$/i;
function axis(text) {
  const m = DMS.exec(text.trim().replace(/\s+/g, ' '));
  if (!m) return null;
  const [d, mi = 0, s = 0] = [m[1], m[2], m[3]].map(v => (v === undefined ? 0 : Number(v)));
  if (mi >= 60 || s >= 60) return null;
  const h = m[4].toUpperCase();
  return { value: (d + mi / 60 + s / 3600) * (h === 'S' || h === 'W' ? -1 : 1), lat: h === 'N' || h === 'S' };
}
function hemisphere(text) {
  const m = /^(.+?[NS])\s*[, ]\s*(.+?[EW])$/i.exec(text) || /^(.+?[EW])\s*[, ]\s*(.+?[NS])$/i.exec(text);
  if (!m) return null;
  const a = axis(m[1]), b = axis(m[2]);
  if (!a || !b || a.lat === b.lat) return null;
  const lat = a.lat ? a.value : b.value, lon = a.lat ? b.value : a.value;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return { ok: false, reason: 'Coordinate out of range' };
  return ok(lat, lon, 'latlon', `${lat.toFixed(5)}, ${lon.toFixed(5)}`);
}

function gridReference(text) {
  const compact = text.toUpperCase().replace(/\s+/g, ' ').trim();
  if (/^[A-HJ-Z]{2}(?: ?\d+){0,2}$/.test(compact)) {
    const { e, n } = parseGridRef(compact); // throws a specific message on a bad square or digits
    const digits = compact.slice(2).replace(/\D/g, '').length / 2;
    const half = digits >= 5 ? 0.5 : 10 ** (5 - digits) / 2; // centre of the referenced square
    const w = bngToWgs84(e + half, n + half);
    return ok(w.lat, w.lon, 'bng', compact, `${GRID_CAVEAT} ${LOCATION_ONLY}`);
  }
  const m = /^(\d{5,6}(?:\.\d+)?)\s*[, ]\s*(\d{5,7}(?:\.\d+)?)$/.exec(compact); // easting, northing in metres
  if (m) {
    const e = Number(m[1]), n = Number(m[2]);
    if (e >= 0 && e < 700000 && n >= 0 && n < 1300000) {
      const w = bngToWgs84(e, n);
      return ok(w.lat, w.lon, 'bng', `E ${e} N ${n}`, `${GRID_CAVEAT} ${LOCATION_ONLY}`);
    }
  }
  return null;
}

export function parseAnywhere(input) {
  const text = String(input ?? '').trim();
  if (!text) return { ok: false, reason: 'Enter coordinates, an OS grid reference, or a place in Search' };
  try {
    if (/[?&](?:latitude|longitude|to)=/.test(text)) {
      const q = text.slice(text.indexOf('?') >= 0 ? text.indexOf('?') : 0).split('#')[0];
      const r = fromDestination(q);
      if (r) return r;
    }
    const pair = /^([+-]?\d+(?:\.\d+)?)\s*[, ]\s*([+-]?\d+(?:\.\d+)?)$/.exec(text);
    if (pair && Math.abs(Number(pair[1])) <= 90 && Math.abs(Number(pair[2])) <= 180) {
      return fromDestination(`to=${pair[1]},${pair[2]}`);
    }
    const h = hemisphere(text);
    if (h) return h;
    const g = gridReference(text);
    if (g) return g;
    if (pair) return { ok: false, reason: 'Coordinate out of range' };
  } catch (error) {
    return { ok: false, reason: String(error?.message || error) };
  }
  return { ok: false, kind: 'place', query: text, reason: 'Searching GridAtlas for this place' };
}
