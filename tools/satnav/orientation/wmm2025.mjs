// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A support: World Magnetic Model 2025 (WMM2025) declination evaluator.
//
// Dependency-free, offline, no network and no location leaves the device.
// Coefficients: NOAA NCEI / BGS WMM2025.COF, header "2025.0 WMM-2025 11/13/2024",
// SHA-256 dfa8597825af4e0b87ff4198a5b4fb661b3c49f4cd090cd0164e0259b075582f.
// The WMM coefficients and source are U.S. Government work in the public domain
// (NCEI: "not licensed or under copyright"). Cite: Chulliat et al. (2025), The
// US/UK World Magnetic Model for 2025-2030: Technical Report, NOAA NCEI,
// https://doi.org/10.25923/prbc-s316. Equations follow report section 1.2.
// Error model (report eq. 43): sigmaD = sqrt(0.26^2 + (5417 / H)^2) degrees, 1 sigma.
// Blackout zone H < 2000 nT (declination unreliable); caution zone 2000 <= H < 6000 nT.

export const WMM2025 = Object.freeze({
  model: 'WMM-2025',
  epoch: 2025.0,
  releaseDate: '2024-11-13',
  validFrom: 2025.0,
  validUntil: 2030.0, // exclusive: NCEI states validity through 31 December 2029
  minAltitudeKm: -1,
  maxAltitudeKm: 850,
  cofSha256: 'dfa8597825af4e0b87ff4198a5b4fb661b3c49f4cd090cd0164e0259b075582f',
  errorModel: Object.freeze({ declinationFloorDeg: 0.26, declinationHScaleNt: 5417 }),
  blackoutHNt: 2000,
  cautionHNt: 6000,
});

// [n, m, g, h, gDot, hDot] in nT and nT/year, exactly as WMM2025.COF.
export const WMM2025_COEFFICIENTS = Object.freeze([
  [1,0,-29351.8,0,12,0],[1,1,-1410.8,4545.4,9.7,-21.5],[2,0,-2556.6,0,-11.6,0],[2,1,2951.1,-3133.6,-5.2,-27.7],[2,2,1649.3,-815.1,-8,-12.1],[3,0,1361,0,-1.3,0],
  [3,1,-2404.1,-56.6,-4.2,4],[3,2,1243.8,237.5,0.4,-0.3],[3,3,453.6,-549.5,-15.6,-4.1],[4,0,895,0,-1.6,0],[4,1,799.5,278.6,-2.4,-1.1],[4,2,55.7,-133.9,-6,4.1],
  [4,3,-281.1,212,5.6,1.6],[4,4,12.1,-375.6,-7,-4.4],[5,0,-233.2,0,0.6,0],[5,1,368.9,45.4,1.4,-0.5],[5,2,187.2,220.2,0,2.2],[5,3,-138.7,-122.9,0.6,0.4],
  [5,4,-142,43,2.2,1.7],[5,5,20.9,106.1,0.9,1.9],[6,0,64.4,0,-0.2,0],[6,1,63.8,-18.4,-0.4,0.3],[6,2,76.9,16.8,0.9,-1.6],[6,3,-115.7,48.8,1.2,-0.4],
  [6,4,-40.9,-59.8,-0.9,0.9],[6,5,14.9,10.9,0.3,0.7],[6,6,-60.7,72.7,0.9,0.9],[7,0,79.5,0,-0,0],[7,1,-77,-48.9,-0.1,0.6],[7,2,-8.8,-14.4,-0.1,0.5],
  [7,3,59.3,-1,0.5,-0.8],[7,4,15.8,23.4,-0.1,0],[7,5,2.5,-7.4,-0.8,-1],[7,6,-11.1,-25.1,-0.8,0.6],[7,7,14.2,-2.3,0.8,-0.2],[8,0,23.2,0,-0.1,0],
  [8,1,10.8,7.1,0.2,-0.2],[8,2,-17.5,-12.6,0,0.5],[8,3,2,11.4,0.5,-0.4],[8,4,-21.7,-9.7,-0.1,0.4],[8,5,16.9,12.7,0.3,-0.5],[8,6,15,0.7,0.2,-0.6],
  [8,7,-16.8,-5.2,-0,0.3],[8,8,0.9,3.9,0.2,0.2],[9,0,4.6,0,-0,0],[9,1,7.8,-24.8,-0.1,-0.3],[9,2,3,12.2,0.1,0.3],[9,3,-0.2,8.3,0.3,-0.3],
  [9,4,-2.5,-3.3,-0.3,0.3],[9,5,-13.1,-5.2,0,0.2],[9,6,2.4,7.2,0.3,-0.1],[9,7,8.6,-0.6,-0.1,-0.2],[9,8,-8.7,0.8,0.1,0.4],[9,9,-12.9,10,-0.1,0.1],
  [10,0,-1.3,0,0.1,0],[10,1,-6.4,3.3,0,0],[10,2,0.2,0,0.1,-0],[10,3,2,2.4,0.1,-0.2],[10,4,-1,5.3,-0,0.1],[10,5,-0.6,-9.1,-0.3,-0.1],
  [10,6,-0.9,0.4,0,0.1],[10,7,1.5,-4.2,-0.1,0],[10,8,0.9,-3.8,-0.1,-0.1],[10,9,-2.7,0.9,-0,0.2],[10,10,-3.9,-9.1,-0,-0],[11,0,2.9,0,0,0],
  [11,1,-1.5,0,-0,-0],[11,2,-2.5,2.9,0,0.1],[11,3,2.4,-0.6,0,-0],[11,4,-0.6,0.2,0,0.1],[11,5,-0.1,0.5,-0.1,-0],[11,6,-0.6,-0.3,0,-0],
  [11,7,-0.1,-1.2,-0,0.1],[11,8,1.1,-1.7,-0.1,-0],[11,9,-1,-2.9,-0.1,0],[11,10,-0.2,-1.8,-0.1,0],[11,11,2.6,-2.3,-0.1,0],[12,0,-2,0,0,0],
  [12,1,-0.2,-1.3,0,-0],[12,2,0.3,0.7,-0,0],[12,3,1.2,1,-0,-0.1],[12,4,-1.3,-1.4,-0,0.1],[12,5,0.6,-0,-0,-0],[12,6,0.6,0.6,0.1,-0],
  [12,7,0.5,-0.1,-0,-0],[12,8,-0.1,0.8,0,0],[12,9,-0.4,0.1,0,-0],[12,10,-0.2,-1,-0.1,-0],[12,11,-1.3,0.1,-0,0],[12,12,-0.7,0.2,-0.1,-0.1],
].map(Object.freeze));

const NMAX = 12;
const RAD = Math.PI / 180;
const A_WGS84 = 6378.137; // km
const F_WGS84 = 1 / 298.257223563;
const E2 = F_WGS84 * (2 - F_WGS84);
const R_REF = 6371.2; // geomagnetic reference radius, km

const index = (n, m) => n * (n + 1) / 2 + m;
const G = new Float64Array(index(NMAX, NMAX) + 1);
const H = new Float64Array(G.length);
const GD = new Float64Array(G.length);
const HD = new Float64Array(G.length);
for (const [n, m, g, h, gd, hd] of WMM2025_COEFFICIENTS) {
  const i = index(n, m);
  G[i] = g; H[i] = h; GD[i] = gd; HD[i] = hd;
}

/** Decimal year from a Date or epoch milliseconds (UTC, leap-year aware). */
export function decimalYear(date) {
  const ms = date instanceof Date ? date.getTime() : date;
  if (!Number.isFinite(ms)) return NaN;
  const y = new Date(ms).getUTCFullYear();
  const start = Date.UTC(y, 0, 1), end = Date.UTC(y + 1, 0, 1);
  return y + (ms - start) / (end - start);
}

function check({ latitude, longitude, altitudeKm, year }) {
  if (![latitude, longitude, altitudeKm, year].every(Number.isFinite)) return 'Non-finite input';
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 360) return 'Latitude or longitude out of range';
  if (Math.abs(latitude) > 89.9999) return 'Geographic pole: declination undefined';
  if (altitudeKm < WMM2025.minAltitudeKm || altitudeKm > WMM2025.maxAltitudeKm) return 'Altitude outside WMM range -1 to 850 km';
  if (year < WMM2025.validFrom || year >= WMM2025.validUntil) return 'Date outside WMM2025 validity 2025.0 to 2030.0';
  return null;
}

/**
 * Full WMM2025 main-field and secular-variation evaluation.
 * Inputs: geodetic latitude/longitude (deg, WGS84), altitude above the
 * ellipsoid in km, decimal year. Returns null-valued fields with a reason
 * when the input is outside the model's validity.
 */
export function evaluateField({ latitude, longitude, altitudeKm = 0, year }) {
  const reason = check({ latitude, longitude, altitudeKm, year });
  if (reason) return { ok: false, reason };
  const phi = latitude * RAD, lambda = longitude * RAD;
  const sinPhi = Math.sin(phi), cosPhi = Math.cos(phi);
  const rc = A_WGS84 / Math.sqrt(1 - E2 * sinPhi * sinPhi);
  const p = (rc + altitudeKm) * cosPhi;
  const z = (rc * (1 - E2) + altitudeKm) * sinPhi;
  const r = Math.hypot(p, z);
  const phiC = Math.asin(z / r);
  const cosT = Math.sin(phiC), sinT = Math.cos(phiC); // theta = colatitude
  const dt = year - WMM2025.epoch;

  // Schmidt semi-normalised associated Legendre functions and d/dtheta.
  const P = new Float64Array(G.length), dP = new Float64Array(G.length);
  P[0] = 1; dP[0] = 0;
  for (let n = 1; n <= NMAX; n++) {
    for (let m = 0; m <= n; m++) {
      const i = index(n, m);
      if (n === m) {
        if (n === 1) { P[i] = sinT; dP[i] = cosT; continue; }
        const k = Math.sqrt((2 * n - 1) / (2 * n)), j = index(n - 1, n - 1);
        P[i] = k * sinT * P[j];
        dP[i] = k * (cosT * P[j] + sinT * dP[j]);
      } else {
        const j1 = index(n - 1, m);
        const k1 = (2 * n - 1) / Math.sqrt(n * n - m * m);
        P[i] = k1 * cosT * P[j1];
        dP[i] = k1 * (cosT * dP[j1] - sinT * P[j1]);
        if (n - 2 >= m) {
          const j2 = index(n - 2, m);
          const k2 = Math.sqrt(((n - 1) * (n - 1) - m * m) / (n * n - m * m));
          P[i] -= k2 * P[j2];
          dP[i] -= k2 * dP[j2];
        }
      }
    }
  }

  let xs = 0, ys = 0, zs = 0, xsd = 0, ysd = 0, zsd = 0;
  for (let n = 1; n <= NMAX; n++) {
    const ratio = Math.pow(R_REF / r, n + 2);
    for (let m = 0; m <= n; m++) {
      const i = index(n, m);
      const cm = Math.cos(m * lambda), sm = Math.sin(m * lambda);
      const g = G[i] + dt * GD[i], h = H[i] + dt * HD[i];
      const a = g * cm + h * sm, ad = GD[i] * cm + HD[i] * sm;
      const b = m * (g * sm - h * cm), bd = m * (GD[i] * sm - HD[i] * cm);
      xs += ratio * a * dP[i];   xsd += ratio * ad * dP[i];
      ys += ratio * b * P[i];    ysd += ratio * bd * P[i];
      zs -= (n + 1) * ratio * a * P[i]; zsd -= (n + 1) * ratio * ad * P[i];
    }
  }
  ys /= sinT; ysd /= sinT;

  // Rotate from geocentric spherical to geodetic (ellipsoidal) frame.
  const psi = phiC - phi, cp = Math.cos(psi), sp = Math.sin(psi);
  const X = xs * cp - zs * sp, Y = ys, Z = xs * sp + zs * cp;
  const Xd = xsd * cp - zsd * sp, Yd = ysd, Zd = xsd * sp + zsd * cp;
  const Hh = Math.hypot(X, Y), F = Math.hypot(Hh, Z);
  const D = Math.atan2(Y, X) / RAD, I = Math.atan2(Z, Hh) / RAD;
  const Hd = (X * Xd + Y * Yd) / Hh;
  const Fd = (X * Xd + Y * Yd + Z * Zd) / F;
  const Dd = (X * Yd - Y * Xd) / (Hh * Hh) / RAD;
  const Id = (Hh * Zd - Z * Hd) / (F * F) / RAD;
  return { ok: true, reason: null, x: X, y: Y, z: Z, h: Hh, f: F,
    declinationDeg: D, inclinationDeg: I,
    xDot: Xd, yDot: Yd, zDot: Zd, hDot: Hd, fDot: Fd,
    declinationDotDegPerYear: Dd, inclinationDotDegPerYear: Id };
}

/** One-sigma WMM2025 declination uncertainty (degrees) for horizontal intensity hNt. */
export function declinationSigmaDeg(hNt) {
  const { declinationFloorDeg: a, declinationHScaleNt: b } = WMM2025.errorModel;
  return Number.isFinite(hNt) && hNt > 0 ? Math.sqrt(a * a + (b / hNt) ** 2) : Infinity;
}

/**
 * Declination with explicit uncertainty and compass-zone classification.
 * `when` may be a Date, epoch ms, or { year } decimal year.
 * ok=false in the blackout zone, outside validity, or on invalid input.
 */
export function declination({ latitude, longitude, altitudeKm = 0, when = Date.now() }) {
  const year = typeof when === 'object' && when !== null && !(when instanceof Date) ? when.year : decimalYear(when);
  const field = evaluateField({ latitude, longitude, altitudeKm: altitudeKm ?? 0, year });
  const base = { model: WMM2025.model, year, declinationDeg: null, sigmaDeg: null, zone: null, hNt: null, expectedFieldNt: null };
  if (!field.ok) return { ...base, ok: false, reason: field.reason };
  const zone = field.h < WMM2025.blackoutHNt ? 'blackout' : field.h < WMM2025.cautionHNt ? 'caution' : 'normal';
  const out = { ...base, declinationDeg: field.declinationDeg, sigmaDeg: declinationSigmaDeg(field.h), zone,
    hNt: field.h, expectedFieldNt: field.f, inclinationDeg: field.inclinationDeg };
  if (zone === 'blackout') return { ...out, ok: false, reason: 'Magnetic blackout zone (H < 2000 nT): compass and declination unreliable' };
  return { ...out, ok: true, reason: null };
}

const normalise = d => (d % 360 + 360) % 360;

// Advance warning for the 1 January 2030 validity cliff. 'replace-soon' starts
// six months ahead so a WMM2030 swap can ship before the evaluator fails closed.
export const WMM2025_REPLACE_SOON_MS = Date.UTC(2029, 6, 1);
export const WMM2025_EXPIRES_MS = Date.UTC(2030, 0, 1);
export function wmmExpiryStatus(now = Date.now()) {
  const ms = now instanceof Date ? now.getTime() : now;
  if (!Number.isFinite(ms)) return 'expired'; // unknown clock: fail closed
  if (ms < Date.UTC(2025, 0, 1)) return 'not-yet-valid';
  if (ms >= WMM2025_EXPIRES_MS) return 'expired';
  return ms >= WMM2025_REPLACE_SOON_MS ? 'replace-soon' : 'ok';
}

// Headings minted by magneticToTrue(). Only these may pass through as 'true':
// a sensor or caller cannot label its own output 'true' to skip correction,
// and re-applying magneticToTrue() to its own output is an exact no-op.
const MINTED = new WeakSet();
export const isWmmCorrected = heading => typeof heading === 'object' && heading !== null && MINTED.has(heading);

/**
 * Convert a magnetic heading to the true-north heading object expected by
 * orient17a-navigation.relativeGuidance(): { reference:'true', degrees,
 * accuracyDeg, timestampMs, disturbed }.
 *
 * heading: { reference, degrees, accuracyDeg, timestampMs, disturbed }
 *   reference 'true' passes through unchanged ONLY if this function minted it
 *   (isWmmCorrected), otherwise it is refused; 'magnetic' is corrected;
 *   'sensor' (W3C absolute orientation) is corrected ONLY when
 *   options.sensorIsMagnetic === true, because the W3C specification does not
 *   say whether its earth frame is magnetic or true north.
 * position: { latitude, longitude, altitudeKm? } (WGS84; never transmitted)
 * options.sigmaMultiplier: declination sigma multiple added linearly to the
 *   heading accuracy (default 2, about 95 per cent), matching the linear
 *   uncertainty sum used by relativeGuidance().
 * Returns { heading, declination, reason }; heading is null when unsafe.
 */
/**
 * Bounded declination cache for render loops. A cached result is reused only
 * while the time is within ageMs, the altitude within altitudeKm and the
 * position within a radius chosen so that reuse error stays below maxErrorDeg
 * ANYWHERE: on each fill the local horizontal declination gradient is measured
 * (two extra evaluations 1 km north and east) and the radius is
 * min(distanceM, share of maxErrorDeg / gradient). Only zone 'normal' results
 * with H >= 1.25 x the caution threshold are cached, so a cached value can
 * never carry across a caution or blackout boundary. In Great Britain
 * (gradient <= 0.009 deg/km, H >= 14,800 nT) the radius is the full 1 km.
 */
export function createDeclinationCache({ distanceM = 1000, ageMs = 86_400_000, altitudeKm: dAlt = 1, maxErrorDeg = 0.015 } = {}) {
  let last = null, hits = 0, misses = 0;
  const KM_LAT = 1 / 111.2;
  function gradientDegPerKm(p, ms) {
    const at = q => declination({ ...q, when: ms });
    const a = at(p), n = at({ ...p, latitude: p.latitude + KM_LAT }),
      e = at({ ...p, longitude: p.longitude + KM_LAT / Math.max(1e-6, Math.cos(p.latitude * RAD)) });
    if (!a.ok || !n.ok || !e.ok) return Infinity;
    const w = d => ((d + 540) % 360) - 180;
    return Math.hypot(w(n.declinationDeg - a.declinationDeg), w(e.declinationDeg - a.declinationDeg));
  }
  function get({ latitude, longitude, altitudeKm = 0 }, when) {
    const ms = when instanceof Date ? when.getTime() : when;
    const st = Number.isFinite(ms) ? wmmExpiryStatus(ms) : 'expired';
    if (last && st !== 'expired' && st !== 'not-yet-valid' && [latitude, longitude, altitudeKm].every(Number.isFinite)) {
      const dLon = ((longitude - last.longitude + 540) % 360) - 180;
      const north = (latitude - last.latitude) * 111_320;
      const east = dLon * 111_320 * Math.cos(((latitude + last.latitude) / 2) * RAD);
      if (Math.hypot(north, east) <= last.radiusM && Math.abs(ms - last.ms) <= ageMs
          && Math.abs(altitudeKm - last.altitudeKm) <= dAlt) { hits++; return last.d; }
    }
    misses++;
    const d = declination({ latitude, longitude, altitudeKm, when: ms });
    last = null;
    if (d.ok && d.zone === 'normal' && d.hNt >= 1.25 * WMM2025.cautionHNt) {
      // Budget: two thirds of maxErrorDeg for horizontal reuse; the rest covers
      // one day of secular change and 1 km of altitude (both <= ~0.002 deg in GB).
      const g = gradientDegPerKm({ latitude, longitude, altitudeKm }, ms);
      const radiusM = Number.isFinite(g) && g > 0 ? Math.min(distanceM, (2 / 3) * maxErrorDeg / g * 1000) : 0;
      if (radiusM > 0) last = { latitude, longitude, altitudeKm, ms, d, radiusM };
    }
    return d;
  }
  const cache = Object.freeze({ get, stats: () => ({ hits, misses, radiusM: last?.radiusM ?? null }), clear: () => { last = null; },
    limits: Object.freeze({ distanceM, ageMs, altitudeKm: dAlt, maxErrorDeg }) });
  CACHES.add(cache);
  return cache;
}
// Only caches built here are honoured, so a caller cannot inject a forged declination.
const CACHES = new WeakSet();

export function magneticToTrue(heading, position, { when = heading?.timestampMs ?? Date.now(), sigmaMultiplier = 2, sensorIsMagnetic = false, cache = null } = {}) {
  const fail = (reason, d = null) => ({ heading: null, declination: d, reason });
  if (!heading || !Number.isFinite(heading.degrees) || heading.degrees < 0 || heading.degrees > 360) return fail('Heading missing or invalid');
  if (heading.reference === 'true') {
    return MINTED.has(heading) ? { heading, declination: null, reason: null }
      : fail('Unverified "true" reference: only WMM-corrected headings pass through');
  }
  const magnetic = heading.reference === 'magnetic' || (heading.reference === 'sensor' && sensorIsMagnetic === true);
  if (!magnetic) return fail(`Heading reference "${heading.reference}" not known to be magnetic north`);
  if (!Number.isFinite(heading.accuracyDeg) || heading.accuracyDeg < 0) return fail('Heading accuracy unknown');
  if (!Number.isFinite(sigmaMultiplier) || sigmaMultiplier < 0) return fail('Invalid sigma multiplier');
  const pos = { latitude: position?.latitude, longitude: position?.longitude, altitudeKm: position?.altitudeKm ?? 0 };
  const d = cache && CACHES.has(cache) ? cache.get(pos, when) : declination({ ...pos, when });
  if (!d.ok) return fail(d.reason, d);
  const corrected = Object.freeze({
    reference: 'true',
    degrees: normalise(heading.degrees + d.declinationDeg),
    accuracyDeg: heading.accuracyDeg + sigmaMultiplier * d.sigmaDeg,
    timestampMs: heading.timestampMs,
    disturbed: heading.disturbed === true,
    source: Object.freeze({ from: heading.reference, model: d.model, declinationDeg: d.declinationDeg, sigmaDeg: d.sigmaDeg,
      sigmaMultiplier, zone: d.zone, altitudeSource: position?.altitudeSource ?? 'caller', altitudeKm: position?.altitudeKm ?? 0 }),
  });
  MINTED.add(corrected);
  return { heading: corrected, declination: d, reason: null };
}
