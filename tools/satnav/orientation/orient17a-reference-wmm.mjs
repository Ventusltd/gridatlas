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
import { magneticToTrue } from './wmm2025.mjs';

export const ACCEPTED_PROVENANCE = Object.freeze(['webkit-magnetic']);

export function trueHeadingFromObservation(observation, fix, now = Date.now()) {
  if (!observation || observation.reference !== 'magnetic') return null;
  if (!ACCEPTED_PROVENANCE.includes(observation.provenance)) return null;
  if (!Number.isFinite(observation.timestampMs) || observation.timestampMs > now) return null;
  if (!Number.isFinite(fix?.latitude) || !Number.isFinite(fix?.longitude)) return null;
  // Declination changes by roughly 0.01 degree per km across Great Britain,
  // so fix accuracy and age are gated by relativeGuidance(), not here.
  const altitudeKm = Number.isFinite(fix.altitudeM) ? fix.altitudeM / 1000
    : Number.isFinite(fix.altitude) ? fix.altitude / 1000 : 0;
  const { heading } = magneticToTrue(observation, {
    latitude: fix.latitude,
    longitude: fix.longitude,
    altitudeKm: Math.min(850, Math.max(-1, altitudeKm)),
  }, { when: observation.timestampMs });
  return heading;
}
