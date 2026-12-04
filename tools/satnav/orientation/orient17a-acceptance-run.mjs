// SPDX-License-Identifier: Apache-2.0
// Runs Claude's independent ORIENT-17A acceptance suites against a target
// checkout (e.g. ChatGPT's exact head) and exits non-zero on any mismatch.
//   node tools/satnav/orientation/orient17a-acceptance-run.mjs --target <dir>
// Each suite computes expected results by its own method and only imports
// the target's modules to obtain ACTUAL results.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const i = process.argv.indexOf('--target');
const target = resolve(i > 0 ? process.argv[i + 1] : here('../../../'));
const suites = ['./orient17a-pose-acceptance.mjs', './orient17a-guidance-acceptance.mjs', './orient17a-arrival-acceptance.mjs'];
let pass = 0, fail = 0, ran = 0;
for (const s of suites) {
  if (!existsSync(here(s))) { console.log(`NOT-RUN ${s} (suite missing)`); fail++; continue; }
  const { run } = await import(pathToFileURL(here(s)).href);
  const r = await run(target);
  ran++;
  for (const c of r.cases.filter(c => !c.pass))
    console.log(`MISMATCH ${s} ${c.id}: expected ${JSON.stringify(c.expected)} actual ${JSON.stringify(c.actual)}${c.note ? ' — ' + c.note : ''}`);
  console.log(`${r.fail ? 'FAIL' : 'PASS'} ${s} ${r.pass}/${r.pass + r.fail}`);
  pass += r.pass; fail += r.fail;
}
const { resolveModules } = await import(pathToFileURL(here('./orient17a-generation.mjs')).href);
console.log(`modules ${JSON.stringify(resolveModules(target))}`);
console.log(`acceptance target=${target} suites=${ran}/${suites.length} pass=${pass} fail=${fail}`);
process.exit(fail || ran !== suites.length ? 1 : 0);
