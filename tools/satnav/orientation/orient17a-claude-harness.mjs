// SPDX-License-Identifier: Apache-2.0
// ORIENT-17A independent verification harness (Claude support branch).
//
// One command runs every guard the owner has put in place against BOTH the
// previous version and this candidate, and refuses the candidate if any
// guard gets worse. It writes a versioned JSON receipt; it never edits the
// repository, STATE.json, atlas/current.json or another agent's branch.
//
// node tools/satnav/orientation/orient17a-claude-harness.mjs \
//   --baseline <worktree of previous commit> --chatgpt <worktree of ChatGPT head> \
//   --cvaa <Ventusltd/cvaa checkout> [--receipt out.json]
//
// Gates (each PASS, FAIL or NOT-RUN with the reason; NOT-RUN is never PASS):
//  G1 unit tests in tools/satnav/orientation (node:test)
//  G2 pinned V9.210 composition proof
//  G3 scope ledger lint and STATE.md parity with the generator
//  G4 differential regression: previous evaluator/boundary vs candidate
//  G5 CVAA vaccines: candidate findings must be a subset of baseline findings
//  G6 ChatGPT staged continuity checks at its exact head, plus Claude's
//     independent acceptance fixtures run against that head
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const repo = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) =>
  (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const sh = (cmd, argv, cwd = repo, extra = {}) => {
  const r = spawnSync(cmd, argv, { cwd, encoding: 'utf8', timeout: 600_000, maxBuffer: 64 << 20, ...extra });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '' };
};
const git = (dir, ...a) => sh('git', a, dir).out.trim();
const gates = [];
const gate = (id, name, fn) => {
  let result;
  try { result = fn(); } catch (e) { result = { status: 'FAIL', detail: String(e?.stack || e).slice(0, 2000) }; }
  gates.push({ id, name, ...result });
  console.log(`${result.status.padEnd(7)} ${id} ${name}${result.summary ? ' — ' + result.summary : ''}`);
};

// G1
gate('G1', 'orientation unit tests', () => {
  const dir = join(repo, 'tools/satnav/orientation');
  const files = readdirSync(dir).filter(f => f.endsWith('.test.mjs')).sort();
  const per = files.map(f => {
    const r = sh(process.execPath, ['--test', join(dir, f)]);
    const n = k => Number((r.out.match(new RegExp(`^# ${k} (\\d+)`, 'm')) || [])[1] ?? NaN);
    return { file: f, pass: n('pass'), fail: n('fail'), code: r.code };
  });
  const ok = files.length > 0 && per.every(p => p.code === 0 && p.fail === 0 && p.pass > 0);
  const pass = per.reduce((s, p) => s + p.pass, 0);
  return { status: ok ? 'PASS' : 'FAIL', summary: `${pass} tests in ${files.length} files`, per };
});

// G2
gate('G2', 'V9.210 pinned composition proof', () => {
  const r = sh(process.execPath, ['tools/proofs/202612032137-orient17a.proof.mjs']);
  return { status: r.code === 0 ? 'PASS' : 'FAIL', summary: r.out.trim().split('\n').at(-1) };
});

// G3
gate('G3', 'scope lint and STATE.md parity', () => {
  const lint = sh(process.execPath, ['tools/scope/loop.mjs', 'lint']);
  const state = sh(process.execPath, ['tools/scope/loop.mjs', 'state', '--stdout']);
  const parity = state.code === 0 && state.stdout === readFileSync(join(repo, 'STATE.md'), 'utf8');
  return { status: lint.code === 0 && parity ? 'PASS' : 'FAIL', summary: `lint ${lint.code === 0 ? 'ok' : 'FAIL'}, parity ${parity ? 'exact' : 'MISMATCH'}` };
});

// G4
gate('G4', 'differential regression vs previous version', () => {
  if (!args.baseline || !existsSync(join(args.baseline, 'tools/satnav/orientation/wmm2025.mjs')))
    return { status: 'NOT-RUN', summary: 'no --baseline worktree with wmm2025.mjs' };
  const script = `
    const [o, n, ob, nb] = await Promise.all([
      import(${JSON.stringify(pathToFileURL(join(args.baseline, 'tools/satnav/orientation/wmm2025.mjs')).href)}),
      import(${JSON.stringify(pathToFileURL(join(repo, 'tools/satnav/orientation/wmm2025.mjs')).href)}),
      import(${JSON.stringify(pathToFileURL(join(args.baseline, 'tools/satnav/orientation/orient17a-reference-wmm.mjs')).href)}),
      import(${JSON.stringify(pathToFileURL(join(repo, 'tools/satnav/orientation/orient17a-reference-wmm.mjs')).href)})]);
    let s = 0x2545F491; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
    let fieldMax = 0, mttMax = 0, accMax = 0, bMax = 0, bothNull = 0, compared = 0, changes = {};
    for (let i = 0; i < 2000; i++) {
      const p = { latitude: -89 + 178 * rnd(), longitude: -180 + 360 * rnd(), altitudeKm: 10 * rnd(), year: 2025 + 4.99 * rnd() };
      const a = o.evaluateField(p), b = n.evaluateField(p);
      if (a.ok !== b.ok) throw new Error('evaluateField validity changed at ' + JSON.stringify(p));
      if (a.ok) fieldMax = Math.max(fieldMax, ...['x','y','z','declinationDeg','inclinationDeg'].map(k => Math.abs(a[k] - b[k])));
      const when = Date.UTC(2025, 0, 1) + (p.year - 2025) * 365.25 * 864e5;
      const h = { reference: 'magnetic', degrees: 360 * rnd(), accuracyDeg: 1 + 20 * rnd(), timestampMs: when };
      const ra = o.magneticToTrue(h, p, { when }).heading, rb = n.magneticToTrue(h, p, { when }).heading;
      if (!!ra !== !!rb) throw new Error('magneticToTrue acceptance changed');
      if (ra) { mttMax = Math.max(mttMax, Math.abs(ra.degrees - rb.degrees)); accMax = Math.max(accMax, Math.abs(ra.accuracyDeg - rb.accuracyDeg)); }
      // Boundary: same inputs to old and new. Old clamps altitude and ignores ages.
      const now = when, fix = { latitude: p.latitude, longitude: p.longitude, accuracyM: 5, timestampMs: now };
      const obs = { ...h, provenance: 'webkit-magnetic', frame: 0, disturbed: false };
      const x = ob.trueHeadingFromObservation(obs, fix, now), y = nb.trueHeadingFromObservation(obs, fix, now);
      if (x && y) { compared++; bMax = Math.max(bMax, Math.abs(((x.degrees - y.degrees + 540) % 360) - 180)); }
      else if (!x && !y) bothNull++;
      else { const k = x ? 'refused-now' : 'accepted-now'; changes[k] = (changes[k] || 0) + 1; }
    }
    // Intended behaviour changes, demonstrated explicitly.
    const now = Date.UTC(2026, 11, 4, 12), fx = { latitude: 51.752, longitude: -1.2577, accuracyM: 5, timestampMs: now };
    const ob0 = { reference: 'magnetic', degrees: 90, accuracyDeg: 10, timestampMs: now, provenance: 'webkit-magnetic' };
    const intended = {
      altitude900kmOld: ob.trueHeadingFromObservation(ob0, { ...fx, altitude: 900000 }, now)?.source?.altitudeSource ?? 'unlabelled (clamped to 850 km)',
      altitude900kmNew: nb.trueHeadingFromObservation(ob0, { ...fx, altitude: 900000 }, now)?.source?.altitudeSource,
      selfLabelledTrueOld: o.magneticToTrue({ ...ob0, reference: 'true' }, fx).heading ? 'passed through' : 'refused',
      selfLabelledTrueNew: n.magneticToTrue({ ...ob0, reference: 'true' }, fx).heading ? 'passed through' : 'refused',
      staleHeading4sOld: ob.trueHeadingFromObservation({ ...ob0, timestampMs: now - 4000 }, fx, now) ? 'accepted' : 'refused',
      staleHeading4sNew: nb.trueHeadingFromObservation({ ...ob0, timestampMs: now - 4000 }, fx, now) ? 'accepted' : 'refused',
      zeroAccuracyOld: ob.trueHeadingFromObservation({ ...ob0, accuracyDeg: 0 }, fx, now) ? 'accepted' : 'refused',
      zeroAccuracyNew: nb.trueHeadingFromObservation({ ...ob0, accuracyDeg: 0 }, fx, now) ? 'accepted' : 'refused',
    };
    console.log(JSON.stringify({ fieldMax, mttMax, accMax, bMax, compared, bothNull, changes, intended }));`;
  const r = sh(process.execPath, ['--input-type=module', '-e', script]);
  if (r.code !== 0) return { status: 'FAIL', summary: 'differential script failed', detail: r.out.slice(-2000) };
  const d = JSON.parse(r.out.trim().split('\n').at(-1));
  // Evaluator must be bit-identical; boundary may differ only within the cache bound (0.02 deg).
  // A candidate that refuses everything must not pass: require broad overlap
  // and assert every intended behaviour change explicitly.
  const intendedOk = d.intended.altitude900kmNew === 'assumed-0km' && d.intended.selfLabelledTrueNew === 'refused'
    && d.intended.staleHeading4sNew === 'refused' && d.intended.zeroAccuracyNew === 'refused';
  const ok = d.fieldMax === 0 && d.mttMax === 0 && d.accMax === 0 && d.bMax < 0.02 && !d.changes['accepted-now']
    && d.compared >= 1500 && (d.changes['refused-now'] || 0) <= 200 && intendedOk;
  return { status: ok ? 'PASS' : 'FAIL', baselineCommit: git(args.baseline, 'rev-parse', 'HEAD'),
    summary: `evaluator max diff ${d.fieldMax}, boundary max diff ${d.bMax.toExponential(2)} deg over ${d.compared}, refused-now ${d.changes['refused-now'] || 0}, accepted-now ${d.changes['accepted-now'] || 0}`, ...d };
});

// G5
gate('G5', 'CVAA vaccines: no new findings vs baseline', () => {
  const inoculate = args.cvaa && join(args.cvaa, 'inoculate.mjs');
  if (!inoculate || !existsSync(inoculate) || !args.baseline) return { status: 'NOT-RUN', summary: 'needs --cvaa and --baseline' };
  // Fails closed: a crash, an invalid registry or unparseable output is never "no findings".
  const findings = dir => {
    const r = sh(process.execPath, [inoculate, dir], args.cvaa);
    if (r.code !== 0 && r.code !== 1) throw new Error(`inoculate exit ${r.code} on ${dir}`);
    if (/REGISTRY INVALID/i.test(r.out)) throw new Error(`CVAA registry invalid on ${dir}`);
    const set = new Set(); let rule = '', rules = 0;
    for (const line of r.out.split('\n')) {
      const m = line.match(/^(FAIL|immune|skip)\s+(\S+)/); if (m) { rules++; rule = m[1] === 'FAIL' ? m[2] : ''; continue; }
      const f = line.match(/^\s+- (.*)$/); if (f && rule && !/^D0 /.test(f[1])) set.add(rule + ': ' + f[1]);
    }
    if (rules < 10) throw new Error(`only ${rules} CVAA rule lines parsed on ${dir}`);
    if (r.code === 1 && set.size === 0 && !/not immune/.test(r.out)) throw new Error(`inoculate failed without findings on ${dir}`);
    return set;
  };
  const base = findings(args.baseline), cand = findings(repo);
  const added = [...cand].filter(f => !base.has(f)), removed = [...base].filter(f => !cand.has(f));
  return { status: added.length ? 'FAIL' : 'PASS', cvaaCommit: git(args.cvaa, 'rev-parse', 'HEAD'),
    summary: `baseline ${base.size}, candidate ${cand.size}, new ${added.length}, cleared ${removed.length} (pre-existing estate debt is reported, not fixed here)`, added, removed };
});

// G6
gate('G6', "ChatGPT continuity at exact head + Claude acceptance fixtures", () => {
  if (!args.chatgpt || !existsSync(join(args.chatgpt, 'tools/satnav/walk/orient17a-continuity.test.mjs')))
    return { status: 'NOT-RUN', summary: 'no --chatgpt worktree with staged continuity modules' };
  const own = sh(process.execPath, ['tools/satnav/walk/orient17a-continuity.test.mjs'], args.chatgpt);
  const fixtures = join(repo, 'tools/satnav/orientation/orient17a-acceptance-run.mjs');
  const indep = existsSync(fixtures) ? sh(process.execPath, [fixtures, '--target', args.chatgpt]) : { code: null, out: 'acceptance runner not present' };
  const tail = s => s.trim().split('\n').slice(-3).join(' | ');
  const status = own.code === 0 && indep.code === 0 ? 'PASS' : 'FAIL';
  return { status, chatgptCommit: git(args.chatgpt, 'rev-parse', 'HEAD'),
    summary: `ChatGPT's own: ${tail(own.out)}; independent: ${tail(indep.out)}`, independentOutput: indep.out.slice(-6000) };
});

const versions = (() => {
  const cur = JSON.parse(readFileSync(join(repo, 'atlas/current.json'), 'utf8'));
  return { productionGeneration: cur.generation, productionLabel: 'V9.197 (per README; production pointer untouched)',
    baseCandidate: 'V9.210 generation 202612032137 (ChatGPT, pinned)', target: 'V9.211 (number owned by ChatGPT; no claim here)' };
})();
const receipt = {
  schema: 'orient17a.claude-harness.v1',
  agent: 'ORIENT-17A Independent Compass Verification and Functional Acceptance Agent (Claude Opus 5.5)',
  candidateCommit: git(repo, 'rev-parse', 'HEAD'),
  candidateDirty: git(repo, 'status', '--porcelain') !== '',
  branch: git(repo, 'branch', '--show-current'),
  node: process.version, ranAt: new Date().toISOString(), versions,
  evidenceClass: 'numerical and unit only; no browser, no physical device',
  gates,
  // A dirty tree is not a commit: its verdict can be at best INCOMPLETE.
  verdict: gates.some(g => g.status === 'FAIL') ? 'FAIL'
    : gates.some(g => g.status === 'NOT-RUN') || git(repo, 'status', '--porcelain') !== '' ? 'INCOMPLETE' : 'PASS',
};
if (args.receipt) writeFileSync(args.receipt, JSON.stringify(receipt, null, 1) + '\n');
console.log(`verdict ${receipt.verdict} (candidate ${receipt.candidateCommit.slice(0, 12)}${receipt.candidateDirty ? ' + uncommitted' : ''})`);
process.exit(receipt.verdict === 'PASS' ? 0 : 1);
