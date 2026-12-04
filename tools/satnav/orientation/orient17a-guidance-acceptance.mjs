// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A guidance acceptance (mandate section 14). Independent verifier.
// Expected values are built here from ECEF unit vectors; the only repo code
// used for EXPECTED values is wmm2025.declination() (declination oracle,
// independently verified against 100 NOAA vectors). ACTUAL values come from
// the target tree's navigation and heading/reference modules.
//
//   node orient17a-guidance-acceptance.mjs --target <repo root>
//
// Exports run(targetDir) -> { cases:[{id,pass,expected,actual,note}], pass, fail }.
import { resolveModules } from './orient17a-generation.mjs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve as resolvePath } from 'node:path';

const NOW = Date.UTC(2026, 11, 4, 12);
const ORIGIN = { latitude: 51.752, longitude: -1.2577 };
const R = 6378137;
const RAD = Math.PI / 180;
const TOL = 1e-6;
const ORACLE = new URL('./wmm2025.mjs', import.meta.url);

// ---------- independent expected maths ----------
const norm360 = d => ((d % 360) + 360) % 360;
const ecef = (lon, lat) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function expectedBearing(obs, tgt) {
  const o = ecef(obs[0], obs[1]), t = ecef(tgt[0], tgt[1]);
  const lam = obs[0] * RAD, phi = obs[1] * RAD;
  const east = [-Math.sin(lam), Math.cos(lam), 0];
  const north = [-Math.sin(phi) * Math.cos(lam), -Math.sin(phi) * Math.sin(lam), Math.cos(phi)];
  const d = [t[0] - o[0], t[1] - o[1], t[2] - o[2]]; // chord, projected onto local tangent plane
  return norm360(Math.atan2(dot(d, east), dot(d, north)) / RAD);
}
const expectedRelative = (bearing, trueHeading) => ((bearing - trueHeading + 540) % 360) - 180;
// Target at distance m along initial bearing b (spherical destination, own implementation).
function destination([lon, lat], b, m) {
  const p1 = lat * RAD, l1 = lon * RAD, th = b * RAD, dl = m / R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(dl) + Math.cos(p1) * Math.sin(dl) * Math.cos(th));
  const l2 = l1 + Math.atan2(Math.sin(th) * Math.sin(dl) * Math.cos(p1), Math.cos(dl) - Math.sin(p1) * Math.sin(p2));
  return [l2 / RAD, p2 / RAD];
}
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// ---------- fixtures ----------
const fix = (o = {}) => ({ longitude: ORIGIN.longitude, latitude: ORIGIN.latitude, accuracyM: 5, timestampMs: NOW - 500, ...o });
const obs = (o = {}) => ({ reference: 'magnetic', provenance: 'webkit-magnetic', degrees: 90, accuracyDeg: 5, timestampMs: NOW - 200, frame: 0, ...o });
const TARGET = destination([ORIGIN.longitude, ORIGIN.latitude], 30, 200);

async function load(targetDir) {
  const dir = join(targetDir, 'tools/satnav/orientation');
  const imp = f => import(pathToFileURL(join(dir, f)).href);
  const gen = resolveModules(targetDir);
  const nav = await import(pathToFileURL(join(targetDir, gen.navigation)).href);
  let toTrue, eligible = null, source;
  if (gen.heading) {
    const h = await import(pathToFileURL(join(targetDir, gen.heading)).href);
    toTrue = (o, f, now) => h.createReference().resolve(o, f, now); // fresh reference per call: no cache leakage
    eligible = (e, frame, t) => h.eligibleObservation(e, frame, t);
    source = gen.heading + ' createReference().resolve';
  } else {
    const w = await imp('orient17a-reference-wmm.mjs');
    toTrue = (o, f, now) => w.trueHeadingFromObservation(o, f, now);
    source = 'orient17a-reference-wmm.mjs trueHeadingFromObservation (fallback)';
    if (existsSync(join(dir, 'heading.mjs'))) {
      const hd = await imp('heading.mjs');
      // No eligibility gate in this tree: the acquisition path is deviceHeading() + provenance stamp.
      eligible = (e, frame, t) => {
        const o = hd.deviceHeading(e, frame);
        return o?.reference === 'magnetic' ? { ...o, accuracyDeg: e.webkitCompassAccuracy, timestampMs: t, frame, provenance: 'webkit-magnetic' } : null;
      };
    }
  }
  return { nav, toTrue, eligible, source };
}

function compassModule(targetDir) {
  const d = join(targetDir, 'atlas/modules');
  if (!existsSync(d)) return null;
  const files = readdirSync(d).filter(f => /orient17a-compass\.js$/.test(f)).sort();
  return files.length ? join(d, files.at(-1)) : null;
}

export async function run(targetDir) {
  const { declination } = await import(ORACLE.href);
  const { nav, toTrue, eligible, source } = await load(targetDir);
  const cases = [];
  const add = (id, pass, expected, actual, note = '') => cases.push({ id, pass: !!pass, expected, actual, note });
  // Full pipeline exactly as the cartridge composes it.
  const pipeline = (o, f, target = TARGET, now = NOW) => {
    const metrics = nav.geometry(f, target, now);
    const heading = o ? toTrue(o, f, now) : null;
    return { metrics, heading, guide: nav.relativeGuidance(metrics, heading, now) };
  };
  const suppressed = (id, o, f, note, target = TARGET, now = NOW) => {
    const { guide, heading } = pipeline(o, f, target, now);
    add(id, guide.relativeDeg === null, 'relativeDeg null', `relativeDeg ${guide.relativeDeg}; reason "${guide.reason}"; trueHeading ${heading ? 'issued' : 'null'}`, note);
  };

  // ---- 1. eight true headings at 45 deg steps, target ~200 m at Oxford ----
  const D = declination({ ...ORIGIN, altitudeKm: 0, when: NOW - 200 });
  const bearing = expectedBearing([ORIGIN.longitude, ORIGIN.latitude], TARGET);
  {
    const m = nav.geometry(fix(), TARGET, NOW);
    add('1.0 geometry bearing', Number.isFinite(m.bearingDeg) && angDiff(m.bearingDeg, bearing) <= TOL,
      `bearing ${bearing.toFixed(9)}`, `bearing ${m.bearingDeg?.toFixed(9)}, distance ${m.distanceM?.toFixed(3)} m`, 'ECEF tangent-plane projection vs target geometry()');
  }
  for (let k = 0; k < 8; k++) {
    const T = 45 * k;
    const magnetic = norm360(T - D.declinationDeg);
    const { guide, heading } = pipeline(obs({ degrees: magnetic }), fix());
    const trueExp = norm360(magnetic + D.declinationDeg);
    const exp = expectedRelative(bearing, trueExp);
    const ok = Number.isFinite(guide.relativeDeg) && angDiff(guide.relativeDeg, exp) <= TOL && angDiff(heading?.degrees, trueExp) <= TOL;
    add(`1.${k + 1} true heading ${T}`, ok, `rel ${exp.toFixed(9)} (true ${trueExp.toFixed(6)}, D ${D.declinationDeg.toFixed(6)})`,
      `rel ${guide.relativeDeg?.toFixed?.(9) ?? guide.relativeDeg} (true ${heading?.degrees?.toFixed?.(6)}) ${guide.label}`, guide.reason ?? '');
  }

  // ---- 2. map rotation independence ----
  {
    const o = obs({ degrees: norm360(100 - D.declinationDeg) });
    const base = pipeline(o, fix()).guide.relativeDeg;
    const rotated = [0, 37, 90, 180, 271].map(mapBearing => {
      const m = nav.geometry(fix(), TARGET, NOW);
      const h = toTrue(o, fix(), NOW);
      return nav.relativeGuidance(m, h, NOW, mapBearing).relativeDeg; // extra arg must be ignored
    });
    add('2.1 API has no map-bearing input', nav.relativeGuidance.length <= 3 && nav.geometry.length <= 3 && rotated.every(r => r === base),
      `arity <=3, relativeDeg constant ${base}`, `relativeGuidance.length ${nav.relativeGuidance.length}, geometry.length ${nav.geometry.length}, values ${[...new Set(rotated)].join(',')}`,
      'relativeDeg = f(target bearing, phone true heading) only');
    const file = compassModule(targetDir);
    if (!file) add('2.2 cartridge arrow source', false, 'compass module present', 'not found', 'atlas/modules/*orient17a-compass.js missing');
    else {
      const src = readFileSync(file, 'utf8');
      const line = src.split('\n').find(l => /arrow\.style\.transform\s*=/.test(l)) ?? '';
      const expr = (line.match(/arrow\.style\.transform\s*=([^;]*)/) || [])[1] ?? '';
      const mapRefs = src.match(/getBearing|rotateTo|setBearing|easeTo|jumpTo|\.bearing\b|mapBearing|map\.on\(\s*['"]rotate/g) ?? [];
      const fixed = /#orient17a-direction\{[^}]*position:fixed/.test(src);
      const ok = /rotate\('\+guide\.relativeDeg\+'deg\)/.test(expr) && !/bearing|map/i.test(expr) && mapRefs.length === 0 && fixed;
      add('2.2 cartridge arrow source', ok, "transform = rotate(guide.relativeDeg); no map bearing; card position:fixed outside map",
        `${file.split('/').slice(-1)[0]}: transform =${expr.trim()}; map-bearing refs ${mapRefs.length ? mapRefs.join(',') : 'none'}; position:fixed ${fixed}`,
        'rotating the map cannot change the phone-relative arrow');
    }
  }

  // ---- 3. staleness and GPS accuracy ----
  suppressed('3.1 stale compass 3001 ms', obs({ timestampMs: NOW - 3001 }), fix());
  suppressed('3.2 stale GPS 10001 ms', obs(), fix({ timestampMs: NOW - 10001 }));
  suppressed('3.3 GPS accuracy 31 m', obs(), fix({ accuracyM: 31 }));
  {
    const { guide } = pipeline(obs({ timestampMs: NOW - 3000 }), fix({ timestampMs: NOW - 10000, accuracyM: 30 }));
    add('3.4 boundary control (3000 ms, 10000 ms, 30 m)', Number.isFinite(guide.relativeDeg), 'arrow shown', `relativeDeg ${guide.relativeDeg}; reason ${guide.reason}`, 'proves 3.1-3.3 fail on the limit, not earlier');
  }

  // ---- 4. declination, tilt, reference ----
  {
    const bl = { longitude: 110, latitude: 85 };
    const dz = declination({ ...bl, altitudeKm: 0, when: NOW - 200 }).zone;
    suppressed('4.1 declination missing (blackout zone)', obs(), fix(bl), `oracle zone ${dz} at 85N 110E`, destination([bl.longitude, bl.latitude], 30, 200));
  }
  {
    const t2030 = Date.UTC(2030, 0, 1);
    suppressed('4.2a out of epoch, obs 2030-01-01 at fixed now', obs({ timestampMs: t2030 }), fix(), 'future timestamp at fixed now');
    suppressed('4.2b out of epoch, now = 2030-01-01T00:00:01Z', obs({ timestampMs: t2030 }), fix({ timestampMs: t2030 }),
      'fresh obs and fix; only WMM2025 validity can refuse (only case not at fixed now)', TARGET, t2030 + 1000);
  }
  if (!eligible) add('4.3 unsupported tilt beta 100', false, 'eligibleObservation null', 'no acquisition function found');
  else {
    const e = { beta: 100, gamma: 0, webkitCompassHeading: 90, webkitCompassAccuracy: 5 };
    const o = eligible(e, 0, NOW - 200);
    const { guide } = pipeline(o, fix());
    add('4.3 unsupported tilt beta 100', o === null && guide.relativeDeg === null, 'observation null, relativeDeg null',
      `observation ${o ? JSON.stringify({ degrees: o.degrees, reference: o.reference }) : 'null'}; relativeDeg ${guide.relativeDeg}`, source.includes('fallback') ? 'fallback: heading.mjs deviceHeading (no eligibility gate in tree)' : '');
  }
  suppressed("4.4 self-labelled 'true'", obs({ reference: 'true' }), fix());
  {
    const self = { reference: 'true', degrees: 90, accuracyDeg: 5, timestampMs: NOW - 200, disturbed: false };
    const g = nav.relativeGuidance(nav.geometry(fix(), TARGET, NOW), toTrue(self, fix(), NOW), NOW);
    add("4.4b self-labelled 'true' through reference only", g.relativeDeg === null, 'relativeDeg null', `relativeDeg ${g.relativeDeg}; reason ${g.reason}`);
  }
  suppressed("4.5 reference 'sensor'", obs({ reference: 'sensor' }), fix());
  suppressed("4.6 provenance 'unverified-absolute'", obs({ provenance: 'unverified-absolute' }), fix());

  // ---- 5. uncertainty ----
  {
    const tgt = destination([ORIGIN.longitude, ORIGIN.latitude], 30, 40);
    const exp = Math.asin(30 / 40) / RAD; // ~48.6 deg from position alone
    suppressed('5.1 combined uncertainty > 45', obs(), fix({ accuracyM: 30 }), `expected position term ${exp.toFixed(2)} deg + heading term`, tgt);
  }
  suppressed('5.2 target within GPS accuracy', obs(), fix({ accuracyM: 25 }), '20 m target, 25 m accuracy', destination([ORIGIN.longitude, ORIGIN.latitude], 30, 20));
  suppressed('5.3 heading accuracy 26 deg', obs({ accuracyDeg: 26 }), fix());
  suppressed('5.4 heading 24.5 + 2 sigma decl > 25', obs({ accuracyDeg: 24.5 }), fix(), `2 sigma = ${(2 * D.sigmaDeg).toFixed(3)} deg`);
  {
    const tgt = destination([ORIGIN.longitude, ORIGIN.latitude], 30, 60);
    const { guide } = pipeline(obs({ accuracyDeg: 10 }), fix({ accuracyM: 30 }), tgt);
    const expU = Math.asin(0.5) / RAD + 10 + 2 * D.sigmaDeg; // 30 + 10 + 0.76 < 45
    add('5.5 control: uncertainty below 45 shown', Number.isFinite(guide.relativeDeg) && Math.abs(guide.uncertaintyDeg - expU) <= 1e-6,
      `shown, uncertainty ${expU.toFixed(6)}`, `relativeDeg ${guide.relativeDeg?.toFixed?.(6)}, uncertainty ${guide.uncertaintyDeg?.toFixed?.(6)}`);
  }

  const pass = cases.filter(c => c.pass).length;
  return { cases, pass, fail: cases.length - pass, source };
}

if (process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--target');
  const target = resolvePath(i > 0 ? process.argv[i + 1] : join(dirname(fileURLToPath(import.meta.url)), '../../..'));
  const r = await run(target);
  console.log(`ORIENT-17A guidance acceptance  target=${target}\nheading path: ${r.source}  now=${new Date(NOW).toISOString()}`);
  for (const c of r.cases) {
    console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}\n      expected: ${c.expected}\n      actual:   ${c.actual}${c.note ? `\n      note:     ${c.note}` : ''}`);
  }
  console.log(`\n${r.pass} pass, ${r.fail} fail`);
  process.exit(r.fail ? 1 : 0);
}
