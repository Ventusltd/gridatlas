// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (HOMING-46, M2): nearest substations to a searched place, and substations by name.
// Pure: no DOM, no map, no network. The cartridge atlas/modules/<G>-pilotnav-substations.js is the only app caller.
//
// What is reused, not re-implemented:
// - Place and postcode search: NONE here. The app uses GridAtlas's own gazetteer cartridge unchanged
//   (gridatlas@08f11b222c53c44d21efd5c145565817c04b43d1 atlas/modules/unified-native-gazetteer.js: postcodes.io, then
//   Nominatim on Enter). Its chosen location is read from window.__GRIDATLAS_PLACE_SEARCH__.last_location_selection
//   (:556-563). That cartridge turns a postcodes.io failure into "no match" (:494-496); searchFailureNote() below only
//   DETECTS this from its public geocoder_failures list (:432-436, :537-542) so the cartridge can say so on screen.
// - Distances and ranking: the neon engine's own measure.nearestSubstations / voltagesKv / representativePoint
//   (gridatlas@08f11b2 atlas/modules/202612020205-secondary-neon-engine.js:3623-3656, :3798-3826, :3869), passed in
//   as `measure`. No geodesy here. Bearing: the composition's pinned grid-distance-maths initialBearingDeg (the
//   satnavSurvey.maths object SatNav itself uses), passed in as `bearingDeg`.
// - Truth rules (CONTRACT section 6): unknown, never zero. No voltage -> 'unknown'. No engine or data -> not measured.

// CONTRACT v1.3 sections 6 and 9 (M5): distance and substation caveats are the estate-canonical STRAIGHT_LINE_CAVEAT,
// imported from the grid-distance-maths copy V9.223 already pins; never retyped.
import { STRAIGHT_LINE_CAVEAT } from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';

const finite = value => typeof value === 'number' && Number.isFinite(value);

export const MIN_KV = 33; // the neon engine's scope (secondary-neon-engine.js:1937); voltage-less sites are kept as unknown
export const CAPTIONS = Object.freeze({
  distance: STRAIGHT_LINE_CAVEAT.distance,
  substation: STRAIGHT_LINE_CAVEAT.substation,
  scope: 'Mapped substations at 33 kV and above from the GridAtlas substation layer (OpenStreetMap). A site with no recorded voltage is shown as unknown.',
  origin: 'Measured from the location GridAtlas search returned (postcodes.io or OpenStreetMap Nominatim).',
  postcode: 'Approximate postcode location; check the actual entrance.',
  navigate: 'SatNav guides on or off road as its mode allows. Where no road route exists the leg is a straight line, and SatNav labels it so. Maps do not grant access.',
});

// The gazetteer's public failure list grew during this query -> a clear message; otherwise null.
// failures = window.__GRIDATLAS_PLACE_SEARCH__.geocoder_failures; since = its length when the query was sent.
export function searchFailureNote(failures, since, query, { anyResults = false } = {}) {
  const list = Array.isArray(failures) ? failures.slice(Math.max(0, since | 0)) : [];
  const q = String(query ?? '').trim();
  const mine = list.filter(f => String(f?.query ?? '').trim() === q);
  if (!mine.length) return null;
  const providers = [...new Set(mine.map(f => f.provider || 'postcodes.io'))].join(', ');
  const detail = [...new Set(mine.map(f => String(f.message || 'request failed')))].join('; ');
  return anyResults
    ? `${providers} search failed (${detail}); the results shown come from the other sources only.`
    : `Location search failed (${providers}: ${detail}). No match here means nothing could be checked, not that the place does not exist. Try again.`;
}

// The engine's substation list shape {at, kv, name, operator}, built with the engine's own parsing. Same filter as
// loadSubstations (secondary-neon-engine.js:3772-3776) except that a site with NO parseable voltage is kept (kv: []),
// so it is shown as 'unknown' instead of silently disappearing.
export function buildSubstationList(features, measure) {
  const out = [];
  for (const feature of Array.isArray(features) ? features : []) {
    const kv = measure.voltagesKv(feature?.properties);
    if (kv.length && Math.max(...kv) < MIN_KV - 0.5) continue;
    const at = measure.representativePoint(feature?.geometry);
    if (!at || !finite(at[0]) || !finite(at[1])) continue;
    out.push({
      at,
      kv: kv.filter(v => v >= MIN_KV - 0.5).sort((a, b) => b - a),
      name: feature.properties?.name || '',
      operator: feature.properties?.operator || feature.properties?.['operator:short'] || '',
    });
  }
  return out;
}

export function kvText(kv) {
  if (!Array.isArray(kv) || !kv.length) return 'unknown';
  return [...new Set(kv.map(v => +v.toFixed(3)))].sort((a, b) => b - a).join(' / ') + ' kV';
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compassPoint = deg => (finite(deg) ? POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] : '');
export const displayName = sub => String(sub?.name || '').trim() || 'Unnamed substation';

// Rows from the engine's nearestSubstations, unchanged in order and km; bearing added; ties flagged, never reordered.
export function describeNearest(measure, list, lat, lon, bearingDeg) {
  if (!measure || typeof measure.nearestSubstations !== 'function') return { state: 'UNKNOWN', rows: [], beyond: null, radiusKm: null, message: 'Substation distances not measured: the GridAtlas engine is not loaded.' };
  if (!Array.isArray(list) || !list.length) return { state: 'UNKNOWN', rows: [], beyond: null, radiusKm: null, message: 'Substation distances not measured: substation data is not loaded.' };
  if (!finite(lat) || !finite(lon)) return { state: 'UNKNOWN', rows: [], beyond: null, radiusKm: null, message: 'Substation distances not measured: the searched place has no usable coordinates.' };
  const found = measure.nearestSubstations(lon, lat, list);
  const row = sub => {
    const b = typeof bearingDeg === 'function' ? bearingDeg(lon, lat, sub.at[0], sub.at[1]) : NaN;
    return Object.freeze({ name: displayName(sub), named: Boolean(String(sub.name || '').trim()), kv: sub.kv, kvText: kvText(sub.kv),
      operator: sub.operator || '', km: sub.km, bearingDeg: finite(b) ? b : null, compass: compassPoint(b), at: sub.at, tie: false });
  };
  const rows = found.map(row);
  for (let i = 0; i < rows.length; i++) {
    if ((i > 0 && rows[i - 1].km === rows[i].km) || (i + 1 < rows.length && rows[i + 1].km === rows[i].km)) rows[i] = Object.freeze({ ...rows[i], tie: true });
  }
  const radiusKm = found.radiusKm ?? null;
  if (rows.length) return { state: 'READY', rows, beyond: null, radiusKm, message: '' };
  const beyond = found.beyondRadiusNearest ? row(found.beyondRadiusNearest) : null;
  if (beyond) return { state: 'READY', rows: [], beyond, radiusKm, message: `No mapped substation within ${radiusKm} km; the nearest is ${beyond.km.toFixed(1)} km away.` };
  return { state: 'READY', rows: [], beyond: null, radiusKm, message: 'No mapped substation was found.' };
}

const fold = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Substation by name: exact name, then name starting with the text, then every word starting a name word. Within a
// rank, nearer to `near` ([lon, lat], engine distanceKm) first when given, else source order. Unnamed sites never match.
export function searchByName(list, query, { limit = 8, near = null, measure = null } = {}) {
  const q = fold(query);
  if (q.length < 3 || !Array.isArray(list)) return [];
  const words = q.split(' ');
  const scored = [];
  list.forEach((sub, index) => {
    const n = fold(sub.name);
    if (!n) return;
    let rank = -1;
    if (n === q || n === q + ' substation') rank = 0;
    else if (n.startsWith(q)) rank = 1;
    else if (words.every(w => n.split(' ').some(t => t.startsWith(w)))) rank = 2;
    if (rank < 0) return;
    const km = near && measure ? measure.distanceKm(near[0], near[1], sub.at[0], sub.at[1]) : null;
    scored.push({ sub, rank, km, index });
  });
  scored.sort((a, b) => a.rank - b.rank || (a.km !== null && b.km !== null ? a.km - b.km : 0) || a.index - b.index);
  return scored.slice(0, limit).map(({ sub, km }) => Object.freeze({ name: displayName(sub), kv: sub.kv, kvText: kvText(sub.kv), operator: sub.operator || '', at: sub.at, km }));
}
