// SPDX-License-Identifier: Apache-2.0
// Corrected drop-in for createArrival() from orient17a-navigation.mjs
// (pinned in V9.210/V9.211, so it is not edited in place). Same signature
// and observe()/reset() contract, three fixes:
//  F5: no 4.5 s trimming window. Evidence is a run of strictly increasing
//      qualifying fixes; any gap > maxGapMs restarts the run. With the old
//      window, steady fixes spaced 2.25-2.5 s apart could never arrive.
//  F6: identity is the pin id AND its coordinate (pass `target` [lon,lat]
//      or a key that encodes it); a moved pin with the same id resets.
//  F7: no wall-clock reads; only the injected `now` is used.
export function createArrival({ radiusM = 15, maxGapMs = 2500, minSpanMs = 2000, minFixes = 3, maxFixAgeMs = 10000 } = {}) {
  // A run is summarised by its first and last timestamps and its length:
  // constant memory, and a confirmed run cannot be un-confirmed by trimming.
  let start = null, last = null, count = 0, highWater = -Infinity, identity = null;
  const reset = () => { start = null; last = null; count = 0; };
  const confirmed = () => count >= minFixes && last - start >= minSpanMs;
  function observe({ fix, metrics, key, target, now, eligible = true }) {
    const id = JSON.stringify([key ?? null, Array.isArray(target) ? target : null]);
    if (id !== identity) { reset(); highWater = -Infinity; identity = id; }
    const t = fix?.timestampMs;
    const qualifies = eligible && Number.isFinite(t) && Number.isFinite(now) && t <= now && now - t <= maxFixAgeMs
      && Number.isFinite(fix.accuracyM) && fix.accuracyM > 0
      && Number.isFinite(metrics?.distanceM) && metrics.distanceM >= 0 && metrics.distanceM + fix.accuracyM <= radiusM;
    if (qualifies && t === last) return confirmed();      // repaint of the same fix never counts twice
    if (!qualifies || t <= highWater) {                    // bad, duplicate-of-older or out-of-order fix
      if (Number.isFinite(t)) highWater = Math.max(highWater, t);
      reset(); return false;
    }
    if (last !== null && t - last > maxGapMs) reset();     // gap: start a new run with this fix
    highWater = t;
    if (start === null) start = t;
    last = t; count++;
    return confirmed();
  }
  return { observe, reset };
}
