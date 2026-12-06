/* ORIENT-17A section 13: GPS course over ground versus compass heading.
 * Independent reference classifier plus deterministic sensitivity study. No repo imports.
 *
 * Rule under test: a disagreement between GPS course and compass heading is NOT evidence of
 * magnetic disturbance unless deliberate alignment (phone pointing along the direction of
 * travel) has been established first, either by an explicit user "align" action or by the
 * heading agreeing with course for alignmentHold seconds of valid motion.
 *
 * Interpretation note: minDisplacement 15 m cannot be reached inside a 5 s window at walking
 * pace (1.0-1.6 m/s gives 5-8 m). So `windowS` is the MINIMUM course baseline span and the
 * heading-averaging span; the course baseline is extended back (up to maxBaselineS) until the
 * straight-line displacement reaches minDisplacement. Course is a least-squares velocity fit
 * over the baseline fixes in a local tangent frame derived from ECEF unit vectors. */

export const DEFAULTS = Object.freeze({
  minSpeed: 0.8, minDisplacement: 15, maxGpsAccuracy: 10, disagreementThreshold: 30,
  alignmentHoldS: 3, windowS: 5,
  // extra (not in mandate, 0 = mandate behaviour): disagreement must persist this long before flagging
  disagreementHoldS: 0,
  // fixed supporting values (not part of the mandated sweep)
  maxBaselineS: 30, alignmentValidityS: 60, maxHeadingAccuracyDeg: 25,
});
export const RESULTS = Object.freeze(['insufficient-motion', 'gps-too-uncertain',
  'alignment-not-established', 'consistent', 'disagreement-with-alignment']);

const R = 6371008.8, D = Math.PI / 180;
const wrap180 = a => ((a % 360) + 540) % 360 - 180;
const unit = (lon, lat) => [Math.cos(lat * D) * Math.cos(lon * D), Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => Math.hypot(a[0], a[1], a[2]);

/** Great-circle distance in metres between two fixes (ECEF unit vectors, atan2 form). */
export function distanceM(a, b) {
  const u = unit(a.longitude, a.latitude), v = unit(b.longitude, b.latitude);
  return R * Math.atan2(norm(cross(u, v)), dot(u, v));
}
/** Initial true bearing a->b from ECEF vectors: project b onto a's local east/north. */
export function bearingDeg(a, b) {
  const u = unit(a.longitude, a.latitude), v = unit(b.longitude, b.latitude);
  const lo = a.longitude * D, la = a.latitude * D;
  const east = [-Math.sin(lo), Math.cos(lo), 0];
  const north = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
  const e = dot(v, east), n = dot(v, north);
  if (Math.hypot(e, n) < 1e-12) return null;
  return (Math.atan2(e, n) / D + 360) % 360;
}
/** Local east/north metres of fix p in the tangent frame at ref (gnomonic-style projection). */
function enu(ref, p) {
  const u = unit(ref.longitude, ref.latitude), v = unit(p.longitude, p.latitude);
  const lo = ref.longitude * D, la = ref.latitude * D;
  const d = dot(u, v), s = R / (d > 0 ? d : 1e-9);
  return [s * dot(v, [-Math.sin(lo), Math.cos(lo), 0]),
    s * dot(v, [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)])];
}
function circularMean(list) {
  let s = 0, c = 0;
  for (const h of list) { s += Math.sin(h.degrees * D); c += Math.cos(h.degrees * D); }
  return list.length && Math.hypot(s, c) > 1e-9 ? (Math.atan2(s, c) / D + 360) % 360 : null;
}

/** Course estimate ending at fixes[i]. Returns {state, course, speed, disp, span} */
function courseAt(fixes, i, p) {
  const last = fixes[i];
  let j = i;
  while (j > 0) {
    const dt = (last.timestampMs - fixes[j].timestampMs) / 1000;
    if (dt >= p.windowS && distanceM(fixes[j], last) >= p.minDisplacement) break;
    if ((last.timestampMs - fixes[j - 1].timestampMs) / 1000 > p.maxBaselineS) break;
    j--;
  }
  const set = fixes.slice(j, i + 1);
  if (set.length < 2) return { state: 'insufficient-motion' };
  if (set.some(f => !(f.accuracyM > 0) || f.accuracyM > p.maxGpsAccuracy)) return { state: 'gps-too-uncertain' };
  // least-squares velocity in local frame at the latest fix
  const t0 = last.timestampMs, pts = set.map(f => [(f.timestampMs - t0) / 1000, ...enu(last, f)]);
  const n = pts.length, mt = pts.reduce((a, q) => a + q[0], 0) / n;
  const me = pts.reduce((a, q) => a + q[1], 0) / n, mn = pts.reduce((a, q) => a + q[2], 0) / n;
  let stt = 0, ste = 0, stn = 0;
  for (const q of pts) { stt += (q[0] - mt) ** 2; ste += (q[0] - mt) * (q[1] - me); stn += (q[0] - mt) * (q[2] - mn); }
  if (stt <= 0) return { state: 'insufficient-motion' };
  const ve = ste / stt, vn = stn / stt, speed = Math.hypot(ve, vn);
  const span = (t0 - set[0].timestampMs) / 1000, disp = distanceM(set[0], last);
  // platform (Doppler) speed of the latest fix, when present, removes the stop-detection lag of the fit
  const repSpeed = Number.isFinite(last.speed) ? last.speed : null;
  if (disp < p.minDisplacement || speed < p.minSpeed || (repSpeed !== null && repSpeed < p.minSpeed))
    return { state: 'insufficient-motion', speed, disp, span, stopped: speed < p.minSpeed || (repSpeed !== null && repSpeed < p.minSpeed) };
  return { state: 'moving', course: (Math.atan2(ve, vn) / D + 360) % 360, speed, disp, span };
}

/**
 * Classify every fix instant. samples = {fixes:[{longitude,latitude,accuracyM,timestampMs,speed?}],
 * headings:[{degrees(true),accuracyDeg,timestampMs}], alignEvents?:[{timestampMs}]}.
 * Returns one record per fix: {timestampMs, result, course, heading, diffDeg, aligned}.
 */
export function classifySeries(samples, params = {}) {
  const p = { ...DEFAULTS, ...params };
  const fixes = [...(samples.fixes || [])].sort((a, b) => a.timestampMs - b.timestampMs);
  const headings = [...(samples.headings || [])].filter(h => Number.isFinite(h.degrees) &&
    Number.isFinite(h.accuracyDeg) && h.accuracyDeg >= 0 && h.accuracyDeg <= p.maxHeadingAccuracyDeg)
    .sort((a, b) => a.timestampMs - b.timestampMs);
  const events = [...(samples.alignEvents || [])].map(e => e.timestampMs).sort((a, b) => a - b);
  const out = [];
  let wasMoving = false, runStart = null, disStart = null, alignedAt = -Infinity, hLo = 0, hHi = 0, ev = 0;
  for (let i = 0; i < fixes.length; i++) {
    const t = fixes[i].timestampMs;
    while (ev < events.length && events[ev] <= t) alignedAt = Math.max(alignedAt, events[ev++]);
    const c = courseAt(fixes, i, p);
    while (hHi < headings.length && headings[hHi].timestampMs <= t) hHi++;
    while (hLo < hHi && headings[hLo].timestampMs < t - p.windowS * 1000) hLo++;
    const heading = circularMean(headings.slice(hLo, hHi));
    let result, diffDeg = null;
    if (c.state !== 'moving' || heading === null) {
      result = c.state === 'moving' ? 'alignment-not-established' : c.state;
      runStart = null; disStart = null;
      // a stop (moving -> insufficient motion) lets the user re-orient the phone: alignment lapses
      if (wasMoving && c.stopped && alignedAt < t) alignedAt = -Infinity;
      if (c.state === 'insufficient-motion') wasMoving = false;
    } else {
      wasMoving = true;
      diffDeg = Math.abs(wrap180(heading - c.course));
      const agree = diffDeg < p.disagreementThreshold;
      if (agree) {
        if (runStart === null) runStart = t;
        if (t - runStart >= p.alignmentHoldS * 1000) alignedAt = t;
        result = 'consistent'; disStart = null;
      } else {
        runStart = null;
        if (disStart === null) disStart = t;
        const valid = Number.isFinite(alignedAt) && t - alignedAt <= p.alignmentValidityS * 1000;
        // an unconfirmed (not yet persistent) disagreement is not evidence either
        result = valid && t - disStart >= p.disagreementHoldS * 1000 ? 'disagreement-with-alignment' : 'alignment-not-established';
      }
    }
    out.push({ timestampMs: t, result, course: c.course ?? null, heading, diffDeg,
      aligned: Number.isFinite(alignedAt) && t - alignedAt <= p.alignmentValidityS * 1000 });
  }
  return out;
}
/** Classification at the latest fix. Only 'disagreement-with-alignment' may suggest disturbance. */
export function classifyDisagreement(samples, params = {}) {
  const s = classifySeries(samples, params);
  return s.length ? s[s.length - 1].result : 'insufficient-motion';
}

/* ---------------- deterministic synthetic walks ---------------- */
export function prng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const g = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, g, range: (lo, hi) => lo + (hi - lo) * u() };
}
const BASE = { longitude: -1.2577, latitude: 51.752 };
export function toFix(eM, nM, extra = {}) {
  return { longitude: BASE.longitude + eM / (R * Math.cos(BASE.latitude * D)) / D, latitude: BASE.latitude + nM / R / D, ...extra };
}

/**
 * kind: 'sideways' | 'wandering' | 'stationary' | 'aligned-clean' | 'aligned-bias' | 'aligned-bias-press'
 * Returns {samples, truth:{disturbedFromMs|null, aligned}}.
 */
export function syntheticWalk(kind, seed, opt = {}) {
  const r = prng(seed), T = opt.durationS ?? 60, t0 = 1_700_000_000_000;
  const sigma = r.range(3, 8), rho = 0.7, speed = kind === 'stationary' ? 0 : r.range(1.0, 1.6);
  const hNoise = r.range(5, 15), c0 = r.range(0, 360), curve = r.range(0, 20), cp = r.range(20, 60);
  const holdErr = r.g() * 4, side = r.u() < 0.5 ? 90 : -90, phone = r.range(0, 360);
  const wPeriod = r.range(15, 40), wPhase = r.range(0, 2 * Math.PI);
  const biasFrom = 20, bias = (r.u() < 0.5 ? 1 : -1) * 40;
  let x = 0, y = 0, ne = r.g() * sigma, nn = r.g() * sigma;
  const fixes = [], headings = [], q = Math.sqrt(1 - rho * rho);
  const courseAtT = t => c0 + curve * Math.sin(2 * Math.PI * t / cp);
  for (let s = 0; s <= T; s++) {
    if (s > 0) { const c = courseAtT(s - 0.5) * D; x += speed * Math.sin(c); y += speed * Math.cos(c);
      ne = rho * ne + q * sigma * r.g(); nn = rho * nn + q * sigma * r.g(); }
    fixes.push(toFix(x + ne, y + nn, { accuracyM: 1.5 * sigma * (1 + 0.1 * r.g()), timestampMs: t0 + s * 1000 }));
  }
  for (let k = 0; k <= T * 2; k++) {
    const t = k / 2, c = courseAtT(t);
    let h;
    if (kind === 'sideways') h = c + side;
    else if (kind === 'wandering') h = c + 70 + 60 * Math.sin(2 * Math.PI * t / wPeriod + wPhase);
    else if (kind === 'stationary') h = phone;
    else h = c + holdErr + (kind.startsWith('aligned-bias') && t >= biasFrom ? bias : 0);
    headings.push({ degrees: ((h + hNoise * r.g()) % 360 + 360) % 360, accuracyDeg: Math.min(25, hNoise * 1.5), timestampMs: t0 + t * 1000 });
  }
  const alignEvents = kind === 'aligned-bias-press' ? [{ timestampMs: t0 + 6000 }] : [];
  const disturbed = kind.startsWith('aligned-bias');
  return { samples: { fixes, headings, alignEvents },
    truth: { disturbedFromMs: disturbed ? t0 + biasFrom * 1000 : null, aligned: kind.startsWith('aligned') }, sigma };
}

export const FALSE_KINDS = ['sideways', 'wandering', 'stationary', 'aligned-clean'];
export const MISS_KINDS = ['aligned-bias', 'aligned-bias-press'];
/** Per-walk rates. naive=true drops the alignment gate (any motion-valid disagreement flags). */
export function evaluate(params = {}, { n = 120, seed = 17, naive = false } = {}) {
  const flagged = s => s.some(x => x.result === 'disagreement-with-alignment' ||
    (naive && x.result === 'alignment-not-established' && x.diffDeg !== null));
  let fa = 0, fn = 0, ft = 0, mt = 0;
  const byKind = {};
  for (const kind of [...FALSE_KINDS, ...MISS_KINDS]) {
    let hits = 0;
    for (let w = 0; w < n; w++) {
      const { samples, truth } = syntheticWalk(kind, seed * 100003 + w * 7919 + kind.length * 104729);
      const series = classifySeries(samples, params);
      const hit = truth.disturbedFromMs === null ? flagged(series)
        : flagged(series.filter(x => x.timestampMs >= truth.disturbedFromMs));
      hits += hit ? 1 : 0;
    }
    byKind[kind] = hits / n;
    if (FALSE_KINDS.includes(kind)) { fa += hits; ft += n; } else { fn += n - hits; mt += n; }
  }
  return { falseRate: fa / ft, missRate: fn / mt, byKind };
}

export const SWEEPS = Object.freeze({
  minSpeed: [0.4, 0.6, 0.8, 1.0, 1.2, 1.6], minDisplacement: [5, 10, 15, 20, 30],
  maxGpsAccuracy: [5, 7.5, 10, 12.5, 15, 20], disagreementThreshold: [15, 20, 30, 40, 50, 60],
  alignmentHoldS: [1, 2, 3, 4, 6], windowS: [3, 5, 7, 10], disagreementHoldS: [0, 2, 4, 6],
});
export function sensitivityTable(opts = {}) {
  const rows = [];
  for (const [name, values] of Object.entries(SWEEPS))
    for (const v of values) { const e = evaluate({ [name]: v }, opts); rows.push({ name, value: v, ...e }); }
  return rows;
}
export function formatTable(rows) {
  const pc = x => (100 * x).toFixed(1).padStart(5) + '%';
  const kinds = [...FALSE_KINDS, ...MISS_KINDS];
  const lines = ['param                  value | false  miss  | ' + kinds.map(k => k.slice(0, 10).padStart(10)).join(' ')];
  for (const r of rows) lines.push(`${r.name.padEnd(22)} ${String(r.value).padStart(5)} | ${pc(r.falseRate)} ${pc(r.missRate)} | ` +
    kinds.map(k => pc(r.byKind[k]).padStart(10)).join(' ') + (DEFAULTS[r.name] === r.value ? '  <- default' : ''));
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const naive = evaluate({}, { naive: true });
  console.log('Naive (no alignment gate) at defaults: false', (100 * naive.falseRate).toFixed(1) + '%', JSON.stringify(naive.byKind));
  console.log(formatTable(sensitivityTable()));
}
