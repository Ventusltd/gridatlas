// SPDX-License-Identifier: Apache-2.0
/**
 * PILOTNAV screening core, development V9.224 (M4 ISOKERAUNIC-24). Pure: no DOM, no fetch, no map.
 *
 * Three answers, each from code GridAtlas already ships. Nothing here measures a distance itself.
 *
 * 1. lightningContext: Ventus Grid Engine createLightningContextEngine, pinned at
 *    Ventusltd/ventus-grid-engine@69b4e88c8464f0310bd67e47ec83ee8afa9e1921 engine/lightning-click-context.js:76-135,
 *    vendored byte-identical under ./vendor/ventus-grid-engine/<sha>/ (see PROVENANCE.txt), called exactly as
 *    gridatlas@f944f8d atlas/labs/lightning-grid/app.mjs:9-21 and :196-204 calls it:
 *      selectFlash(f, {radiusKm, minimumKv, solarLimit:30, substationLimit:6})
 *    - six substations at the selected minimum voltage, nearest first, NO radius limit on substations;
 *    - radiusKm limits nearby REPD solar projects only;
 *    - Point, Polygon and MultiPolygon locations (v9-geodesy representativePoint), normalised voltage (voltagesKv).
 *    A substation with no declared voltage is never eligible (v9-nearest-search.js:79): unknown, not 0 kV.
 * 2. flashesNear: individual optical flashes the uk-lightning-overlay already loaded, by the same engine
 *    distanceKm (v9-geodesy.js:29-46). The overlay owns the feed, period and coverage; this never fetches.
 * 3. vicinityFrom: the neon engine's own nearestSubstations + its own distanceKm (gridatlas
 *    atlas/modules/202612020205-secondary-neon-engine.js:3656, :3798-3826). Bands 2/5/10/25 km.
 *
 * Bearings are a Pilot output (cosmic@36b7d03 tools/explore/theme/pilot-lightning.js:358-375) that GridAtlas's lab
 * does not show; they come from the same pinned engine's initialBearingDeg (v9-geodesy.js:133-139) and are
 * labelled as an addition, never as a GridAtlas field.
 */
import {
  createLightningContextEngine, caveat as ENGINE_CAVEAT
} from './vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/lightning-click-context.js';
import {
  distanceKm, initialBearingDeg
} from './vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/v9-geodesy.js';

// One MAP deep-link builder on both sides (Pilot pilot-lightning.js:582 uses the same function): Pipeline News, verbatim.
import { buildAtlasV9DeepLink } from './vendor/pipelinenews-ce0a1a1/202609040044-atlas-pointer-deep-link.mjs';
// Estate-canonical straight-line caveats, from the grid-distance-maths copy V9.223 already pins.
import { STRAIGHT_LINE_CAVEAT } from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
export { buildAtlasV9DeepLink, STRAIGHT_LINE_CAVEAT };

export const schema = 'gridatlas.pilotnav.screening.v1';
export const ENGINE_PIN = 'Ventusltd/ventus-grid-engine@69b4e88c8464f0310bd67e47ec83ee8afa9e1921';
export { ENGINE_CAVEAT };

/** gridatlas@f944f8d atlas/labs/lightning-grid/app.mjs:196-204 and index.html:76-79, unchanged. */
export const LAB_OPTIONS = Object.freeze({ solarLimit: 30, substationLimit: 6 });
export const RADIUS_CHOICES_KM = Object.freeze([5, 10, 20, 50]);
export const MINIMUM_KV_CHOICES = Object.freeze([0, 132, 275, 400]);
export const DEFAULTS = Object.freeze({ radiusKm: 20, minimumKv: 132 });
export const BANDS_KM = Object.freeze([2, 5, 10, 25]);

/** CONTRACT.md section 6 (v1.3). */
export const CAPTIONS = Object.freeze({
  // CONTRACT v1.3 section 6: Pilot's wording (cosmic@7af3900 pilot-lightning.js:386-387 OBS + SCOPE) verbatim,
  // and the estate-canonical STRAIGHT_LINE_CAVEAT (grid-distance-maths) for distances.
  lightning: 'Optical flashes seen from orbit by the MTG Lightning Imager; not confirmed ground strikes. Engine-computed straight-line distances and bearings from a chosen point, as GridAtlas shows them. Not recorded fault data, not a lightning current path and not a surge-protection study (specialist firms do those). Use it to open a discussion of surge-protection coordination.',
  distance: STRAIGHT_LINE_CAVEAT.distance,
  substation: STRAIGHT_LINE_CAVEAT.substation,
  coverage: STRAIGHT_LINE_CAVEAT.coverage,
  unknownFeed: 'Lightning data UNKNOWN here: the lightning layer is off, still loading or failed. Unknown, not zero flashes.',
  unknownEngine: 'Nearest substation not measured: the grid engine has not loaded its substations. Unknown, not 0 km.',
  bearing: 'Bearing is a Pilot addition from the same pinned engine (initial great-circle bearing), not a GridAtlas readout.',
  substationsNone: 'No eligible located substation found in the loaded records. Not evidence that none exists.',
  solarNone: 'No eligible identified REPD solar project in this radius among the loaded records. This is not a site exposure assessment.',
  noVoltage: 'Substations with no declared voltage are not eligible for this search: unknown voltage, not 0 kV.'
});

const finite = x => typeof x === 'number' && Number.isFinite(x);
const COMPASS16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compass16(deg) { return finite(deg) ? COMPASS16[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16] : null; }

/**
 * Index the loaded substations and solar features once, as the lab does (app.mjs:56-76).
 * issues: source-load failures; any issue makes every answer PARTIAL, never complete.
 */
export function createScreening({ substations = [], solarProjects = [], issues = [] } = {}) {
  const engine = createLightningContextEngine({ substations, solarProjects });
  const sourceIssues = Object.freeze(issues.map(String));
  return Object.freeze({
    engine,
    issues: sourceIssues,
    /** The lab call, unchanged, plus a state and the captions. The engine context is returned untouched. */
    lightningContext(flash, { radiusKm = DEFAULTS.radiusKm, minimumKv = DEFAULTS.minimumKv } = {}) {
      const ctx = engine.selectFlash(flash, { radiusKm, minimumKv, ...LAB_OPTIONS });
      const bearings = ctx.substations.map(s => {
        const deg = initialBearingDeg(ctx.event.lon, ctx.event.lat, s.location.lon, s.location.lat);
        return { source_site_id: s.source_site_id, name: s.name, bearing_deg: deg, compass: compass16(deg) };
      });
      const empty = !engine.dataset_summary.total_substations;
      return {
        schema, engine_pin: ENGINE_PIN,
        state: empty ? 'UNKNOWN' : sourceIssues.length ? 'PARTIAL' : 'READY',
        context: ctx, bearings, issues: sourceIssues,
        // Pipeline News MAP links, one per nearby solar row, in the same order ('' when the builder fails closed).
        map_links: ctx.nearby_solar.map(p => buildAtlasV9DeepLink({ repd_ref: p.repd_ref, name: p.name, technology: p.technology,
          capacity_mw: p.capacity_mw, latitude: p.location.lat, longitude: p.location.lon })),
        captions: [CAPTIONS.lightning, CAPTIONS.distance, CAPTIONS.substation, CAPTIONS.coverage, ENGINE_CAVEAT, CAPTIONS.noVoltage, CAPTIONS.bearing]
      };
    }
  });
}

/**
 * Flashes the overlay has loaded, nearest first, by the engine distance.
 * overlay: window.__GRIDATLAS_MODULES__.ukLightning (uk-lightning-overlay 202610291043, line 400) or null.
 * Only individual optical flash Points count; aggregated cells are reported, never turned into flashes.
 */
export function flashesNear(overlay, lat, lon, { maxKm = 50, limit = 20 } = {}) {
  const base = { schema, source: 'uk-lightning-overlay (EUMETSAT MTG LI L2-LFL)', caption: CAPTIONS.lightning };
  if (!finite(lat) || !finite(lon)) return { ...base, state: 'UNKNOWN', reason: 'no valid point', flashes: null, window: null };
  const S = overlay && overlay.state;
  const res = S && S.on ? S.res : null;
  if (!res || res.mode === 'fail' || !Array.isArray(res.ev)) {
    return { ...base, state: 'UNKNOWN', reason: !S ? 'lightning module absent' : !S.on ? 'lightning layer off'
      : !res ? 'lightning still loading' : 'lightning load failed: ' + String(res.fail || 'unknown'),
      flashes: null, window: null, caption_unknown: CAPTIONS.unknownFeed };
  }
  let aggregated = 0;
  const all = [];
  for (const f of res.ev) {
    const c = f && f.geometry && f.geometry.type === 'Point' && f.geometry.coordinates;
    if (!c || !finite(c[0]) || !finite(c[1]) || f.properties?.observation_kind !== 'optical_lightning_flash') { aggregated++; continue; }
    const km = distanceKm(lon, lat, c[0], c[1]);
    if (km <= maxKm) all.push({ id: f.id == null ? null : String(f.id), km, at: [c[0], c[1]], time_utc: f.properties.time_utc || null });
  }
  all.sort((a, b) => a.km - b.km || String(a.id).localeCompare(String(b.id)));
  const w = res.w || {};
  const failures = Array.isArray(res.fl) ? res.fl.length : 0;
  const partial = failures > 0 || aggregated > 0 || !!res.cl;
  return { ...base, state: partial ? 'PARTIAL' : 'READY',
    reason: partial ? [failures ? failures + ' source request(s) failed' : '', aggregated ? aggregated + ' record(s) are not individual flashes' : '',
      res.cl ? 'clustered display' : ''].filter(Boolean).join('; ') : null,
    flashes: all.slice(0, limit), within_km: maxKm, total_within: all.length,
    window: { period: w.period ?? S.period ?? null, start: w.s ?? null, end: w.e ?? null },
    coverage_note: 'Only the period the lightning layer has loaded was searched; earlier periods are unknown, not zero.' };
}

/**
 * The neon engine's own answer. link: window.__GRIDATLAS_NEON_LINKS__.
 * nearest = nearestSubstations(lon, lat, link.substations)[0] (or its beyondRadiusNearest); bands count the same
 * qualifying list (>= MIN_KV) with the engine's own distanceKm. Unclassified = loaded features that did not qualify
 * (no declared voltage, below MIN_KV, or no location): reported, never counted as zero.
 */
export function vicinityFrom(link, lat, lon, { engineSha = null } = {}) {
  const engine = 'neon-engine' + (engineSha ? '@' + engineSha : '') + (link && link.generation ? ' (' + link.generation + ')' : '');
  const m = link && link.measure;
  if (!finite(lat) || !finite(lon) || !m || typeof m.nearestSubstations !== 'function' || typeof m.distanceKm !== 'function'
      || !Array.isArray(link.substations) || !link.substations.length) {
    return { schema, state: 'UNKNOWN', nearest: null, bands: null, unclassified: null, engine, caption: CAPTIONS.unknownEngine };
  }
  const list = m.nearestSubstations(lon, lat, link.substations);
  const top = list[0] || list.beyondRadiusNearest || null;
  const nearest = top ? { name: top.name || null, kv: top.kv, km: top.km,
    bearingDeg: initialBearingDeg(lon, lat, top.at[0], top.at[1]), at: top.at,
    beyond_draw_radius: !list[0], draw_radius_km: list.radiusKm } : null;
  const bands = {};
  for (const b of BANDS_KM) bands[b] = 0;
  for (const s of link.substations) {
    const km = m.distanceKm(lon, lat, s.at[0], s.at[1]);
    for (const b of BANDS_KM) if (km <= b) bands[b]++;
  }
  const loaded = finite(link.substations_loaded) ? link.substations_loaded : null;
  return { schema, state: 'READY', nearest, bands, minimum_kv: m.MIN_KV ?? link.minimum_kv ?? null,
    unclassified: loaded === null ? null : loaded - link.substations.length,
    engine, caption: CAPTIONS.distance, bearing_note: CAPTIONS.bearing };
}
