// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (HOMING-46, M2): the one bridge from a Pilot fly-to point to the SatNav destination.
// CONTRACT.md section 5: SatNav (satnav-waypoint-map, R02) owns TO / FROM / pins / return-to-start / GPS. This module
// stores nothing. It hands the point to R02's own public entry, satnavSurvey.transferSearchDestination(), which is the
// same path GridAtlas search already uses (gridatlas@08f11b2 atlas/modules/202612041613-kuiper-r02-camera.js:708-726):
// - while GPS is tracking: prepareAssetDestination (convergence-unlimited.mjs) replaces the plan from the fix;
// - otherwise: validateDestinationLeg (unified-destination-unlimited.mjs) then setPin('to').
// Either way R02 emits satnav:pins, so guidance is invalidated and recomputed by the existing walk and compass.
// A straight line is never presented as a route: the label says "Location only" (S5) and R02's own guidance text
// labels unrouted legs exactly as V9.223 does.

export const LOCATION_ONLY = 'Location only';

const finite = value => typeof value === 'number' && Number.isFinite(value);

// The coordinate order SatNav uses everywhere is [longitude, latitude].
export function destinationHandle(lat, lon, label) {
  if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const text = typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
  return Object.freeze({ at: Object.freeze([lon, lat]), label: `${text} (${LOCATION_ONLY})` });
}

// survey = document.querySelector('#satnav-compact').satnavSurvey (frozen R02 API).
// view   = window.__GRIDATLAS_PILOTNAV__?.view (optional); narrow = phone layout (< 700 px wide).
// Returns { ok:true, at } or { ok:false, reason } with R02's own reason text where R02 refused.
export function navigateTo(survey, { lat, lon, label } = {}, { view = null, narrow = false } = {}) {
  if (!survey || typeof survey.transferSearchDestination !== 'function') return { ok: false, reason: 'SatNav is still loading' };
  const handle = destinationHandle(lat, lon, label);
  if (!handle) return { ok: false, reason: 'Not a valid latitude and longitude' };
  const loopBefore = typeof survey.isClosedLoop === 'function' ? survey.isClosedLoop() : null;
  let result;
  try { result = survey.transferSearchDestination(handle); }
  catch (error) { return { ok: false, reason: String(error?.message || error) }; }
  if (!result || result.ok !== true) return { ok: false, reason: result?.reason || 'SatNav refused the destination' };
  // R02 opens its panel on success. On a phone two sheets must not overlap (CONTRACT section 7), so the Pilot sheet
  // closes; nothing else changes (pins, loop and the GPS watch are R02's).
  if (narrow && view && typeof view.isOpen === 'function' && view.isOpen() && typeof view.close === 'function') view.close();
  return { ok: true, at: handle.at, loopBefore, loopAfter: typeof survey.isClosedLoop === 'function' ? survey.isClosedLoop() : null };
}
