// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A integration boundary: magnetic observation -> true heading.
// Proposed V9.211 boundary by Claude (support branch engineering/claude-orient17a-wmm)
// for review by the ORIENT-17A integration agent. Same signature as the pinned
// V9.210 stub orient17a-reference.mjs (left untouched); a new composition swaps the import.
//
// Rules kept from the stub: never substitute zero declination, never relabel
// generic absolute orientation. Only WebKit's webkitCompassHeading, which
// WebKit documents as relative to magnetic north, is corrected. Chromium's
// deviceorientationabsolute ("unverified-absolute") stays rejected until a
// field check establishes its reference on the device in use.
//
// This boundary establishes MODEL validity (declination and its uncertainty
// at a valid position, date and altitude). It does not establish that the
// phone's magnetometer is right: disturbance and calibration are separate.
import { magneticToTrue, createDeclinationCache, wmmExpiryStatus, WMM2025 } from './wmm2025.mjs';

export const ACCEPTED_PROVENANCE = Object.freeze(['webkit-magnetic']);

// Engineering limits, exported so tests and reviewers see one source.
export const BOUNDARY_LIMITS = Object.freeze({
  maxObservationAgeMs: 3000,    // matches relativeGuidance() heading freshness
  maxFixAgeMs: 10000,           // matches geometry() fix freshness
  maxHeadingAccuracyDeg: 180,   // larger is not a measurement; relativeGuidance() caps at 25 after correction
  maxAltitudeAccuracyM: 500,    // altitude moves GB declination ~0.002 deg/km, so this is generous
});

/**
 * Altitude for the WMM evaluation. Measured altitude is used only when it is
 * a finite number of metres, inside the WMM domain (-1 to 850 km), AND the
 * platform supplies a finite, positive altitude accuracy no worse than
 * maxAltitudeAccuracyM. Anything else is unavailable and replaced by the
 * documented 0 km approximation. Values are never clamped.
 *
 * Why 0 km is safe: WMM2025 at Oxford, 4 December 2026, gives D = 0.84438 deg
 * at 0 km, 0.84346 at 0.5 km, 0.84254 at 1 km and 0.83517 at 5 km. Across
 * Great Britain the vertical gradient is 0.0011 to 0.0020 deg/km, so assuming
 * 0 km at Ben Nevis (1.345 km) costs at most ~0.0027 deg, under 0.7 per cent
 * of the one-sigma declination uncertainty (~0.37 to 0.45 deg).
 * W3C GeolocationCoordinates.altitude is metres above the WGS84 ellipsoid,
 * which is the height WMM expects.
 */
export function altitudeFromFix(fix) {
  const assumed = reason => ({ altitudeKm: 0, altitudeSource: 'assumed-0km', reason });
  const metres = fix?.altitudeM ?? fix?.altitude;
  if (metres === undefined || metres === null) return assumed('Altitude not provided');
  if (typeof metres !== 'number' || !Number.isFinite(metres)) return assumed('Altitude not a finite number');
  const km = metres / 1000;
  if (km < WMM2025.minAltitudeKm || km > WMM2025.maxAltitudeKm) return assumed('Altitude outside WMM domain');
  const accuracy = fix?.altitudeAccuracyM ?? fix?.altitudeAccuracy;
  if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) return assumed('Altitude accuracy missing or invalid');
  if (accuracy > BOUNDARY_LIMITS.maxAltitudeAccuracyM) return assumed('Altitude accuracy too poor');
  return { altitudeKm: km, altitudeSource: 'measured', reason: null };
}

const finiteNumber = v => typeof v === 'number' && Number.isFinite(v);

// One cache per page: the cartridge calls this on every 250 ms render.
const cache = createDeclinationCache();
export const declinationCacheStats = () => cache.stats();

/** Same as trueHeadingFromObservation() but also says why a heading was refused. */
export function evaluateObservation(observation, fix, now = Date.now()) {
  const refuse = reason => ({ heading: null, reason });
  if (!finiteNumber(now)) return refuse('Clock unavailable');
  if (!observation || observation.reference !== 'magnetic') return refuse('Reference not magnetic');
  if (!ACCEPTED_PROVENANCE.includes(observation.provenance)) return refuse('Provenance not accepted');
  if (!finiteNumber(observation.degrees) || observation.degrees < 0 || observation.degrees >= 360) return refuse('Heading out of range');
  const acc = observation.accuracyDeg;
  if (!finiteNumber(acc) || acc <= 0 || acc > BOUNDARY_LIMITS.maxHeadingAccuracyDeg) return refuse('Heading accuracy not a measurement');
  const t = observation.timestampMs;
  if (!finiteNumber(t) || t > now) return refuse('Heading timestamp invalid or in the future');
  if (now - t > BOUNDARY_LIMITS.maxObservationAgeMs) return refuse('Heading stale');
  if (!fix || !finiteNumber(fix.latitude) || !finiteNumber(fix.longitude)
      || Math.abs(fix.latitude) > 90 || Math.abs(fix.longitude) > 180) return refuse('Position invalid');
  if (!finiteNumber(fix.timestampMs) || fix.timestampMs > now) return refuse('Fix timestamp invalid or in the future');
  if (now - fix.timestampMs > BOUNDARY_LIMITS.maxFixAgeMs) return refuse('Fix stale');
  const expiry = wmmExpiryStatus(t);
  if (expiry === 'expired' || expiry === 'not-yet-valid') return refuse('WMM2025 not valid at this date');
  const alt = altitudeFromFix(fix);
  const result = magneticToTrue(observation, {
    latitude: fix.latitude,
    longitude: fix.longitude,
    altitudeKm: alt.altitudeKm,
    altitudeSource: alt.altitudeSource,
  }, { when: t, cache });
  if (!result.heading) return refuse(result.reason);
  // Caution zone (2000 <= H < 6000 nT): refused, matching the V9.211 adapter.
  // The WMM error model still applies there, but horizontal-field compasses
  // become unreliable; the arrow stays suppressed rather than widened.
  if (result.heading.source.zone !== 'normal') return refuse('Magnetic caution zone: compass unreliable');
  return { heading: result.heading, reason: null, expiry };
}

export function trueHeadingFromObservation(observation, fix, now = Date.now()) {
  return evaluateObservation(observation, fix, now).heading;
}
