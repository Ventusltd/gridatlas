// SPDX-License-Identifier: Apache-2.0
// Pose/tilt acceptance suite: independent W3C Z-X'-Y'' rotation-matrix oracle
// (orient17a-acceptance-fixtures.mjs) versus the target's RUNTIME acquisition
// path. If the target has orient17a-v9211-heading.mjs, its eligibleObservation
// is the runtime path; otherwise heading.mjs deviceHeading is.
//   node orient17a-pose-acceptance.mjs --target <dir>
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolveModules } from './orient17a-generation.mjs';
import { CASES, toEvent, wrapDiff } from './orient17a-acceptance-fixtures.mjs';

const TOL = 1e-6, T0 = Date.UTC(2026, 11, 4, 12);
const mod = (dir, f) => import(pathToFileURL(join(dir, 'tools/satnav/orientation', f)).href);

export async function run(targetDir) {
  const { deviceHeading } = await mod(targetDir, 'heading.mjs');
  const gen = resolveModules(targetDir), hasV9211 = !!gen.heading;
  const runtime = hasV9211
    ? (await import(pathToFileURL(join(targetDir, gen.heading)).href)).eligibleObservation
    : (ev, a) => deviceHeading(ev, a);
  const cases = [];
  let rawUnsafe = 0;
  for (const c of CASES) {
    const ev = toEvent(c.inputs);
    const actual = runtime(ev, c.inputs.screenAngle, T0)?.degrees ?? null;
    const raw = deviceHeading(ev, c.inputs.screenAngle)?.degrees ?? null;
    if (c.expected === null && raw !== null) rawUnsafe++;
    const pass = c.expected === null ? actual === null
      : actual !== null && Math.abs(wrapDiff(actual, c.expected)) <= TOL;
    cases.push({ id: 'pose/' + c.id, pass, expected: c.expected, actual,
      note: c.expected === null && actual !== null ? 'value emitted where suppression is required' : undefined });
  }
  // Information: the pinned heading.mjs alone emits values past vertical.
  cases.push({ id: 'pose/info-raw-heading-mjs-unsafe-count', pass: true, expected: 'informational', actual: rawUnsafe,
    note: hasV9211 ? 'heading.mjs alone emits these; V9.211 eligibleObservation gates them' : 'runtime path is heading.mjs' });
  const fail = cases.filter(c => !c.pass).length;
  return { cases, pass: cases.length - fail, fail, source: hasV9211 ? gen.heading : 'heading.mjs' };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--target');
  const r = await run(resolve(i > 0 ? process.argv[i + 1] : fileURLToPath(new URL('../../../', import.meta.url))));
  for (const c of r.cases.filter(c => !c.pass)) console.log(`FAIL ${c.id} expected ${c.expected} actual ${c.actual}`);
  console.log(`pose acceptance (${r.source}): ${r.pass} pass, ${r.fail} fail`);
  process.exit(r.fail ? 1 : 0);
}
