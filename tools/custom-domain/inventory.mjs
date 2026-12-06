/**
 * Base-path inventory for the gridatlas.globalgrid2050.com custom domain.
 *
 *   node tools/custom-domain/inventory.mjs          # human report
 *   node tools/custom-domain/inventory.mjs --json   # machine report
 *
 * Lists every runtime path that depends on the site being served under
 * /gridatlas/. "Runtime" means a file the browser actually loads: the root
 * redirect page, the loader, a composition (atlas/current.json and every
 * pinned atlas/v/<gen>/current.json), the immutable shell it names (minus the
 * shell scripts its cartridges replace), and every cartridge it composes.
 * Everything else that mentions the old address (archives, workflow archive,
 * historical manifests, docs, tools) is counted separately as not loaded.
 *
 * Kinds:
 *   home-absolute  'https://ventusltd.github.io/gridatlas/...': answers with a
 *                  redirect once the custom domain is set
 *   root-gridatlas '/gridatlas/...' root-absolute: resolves to a missing path
 *                  at a domain root unless it is a virtual route
 *   root-sibling   '/uk_renewables_pipeline/...' root-absolute: owned by the
 *                  sibling site globalgrid2050.com; 404 at this domain's root
 *   virtual-route  '/gridatlas/...' intercepted by same-origin pathname
 *   metadata       an address recorded in a composition but not read by the
 *                  loader (live_route, release_route, data source records)
 * Node built-ins only; no network.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const HOME = 'https://ventusltd.github.io/gridatlas/';
const HOME_RE = /https?:\/\/ventusltd\.github\.io\/gridatlas(?:\/[^'"`\s)<>\\]*)?/g;
const ROOT_RE = /(['"`])(\/gridatlas\/[^'"`\s]*)\1/g;
const SIBLING_RE = /(['"`])(\/uk_renewables_pipeline\/[^'"`\s]*)\1/g;
/* Root-absolute /gridatlas/ strings that are intercepted by same-origin
   pathname in a fetch wrapper, so they never reach the network at any base. */
export const VIRTUAL_ROUTES = new Set(['/gridatlas/ukpn-secondary-sites.map-ready']);
const METADATA_KEYS = new Set(['live_route', 'release_route', 'route']);

const rel = p => path.relative(ROOT, p).split(path.sep).join('/');
const read = p => fs.readFileSync(p, 'utf8');

/* Every runtime file one composition loads, as repo-relative paths. */
export function compositionFiles(currentPath) {
  const dir = path.dirname(currentPath);
  const current = JSON.parse(read(currentPath));
  const files = new Set([rel(currentPath)]);
  const loader = path.join(dir, 'index.html');
  if (fs.existsSync(loader)) files.add(rel(loader));
  const shellIndex = path.resolve(dir, current.shell.index);
  const shellBase = path.resolve(dir, current.shell.base);
  files.add(rel(shellIndex));
  const replaced = new Set((current.cartridges || []).filter(c => c.slot === 'replace-script').map(c => c.replace_script));
  const html = read(shellIndex);
  for (const [, attr] of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
    if (/^[a-z]+:/i.test(attr) || attr.startsWith('#') || attr.startsWith('/')) continue;
    const file = path.resolve(shellBase, attr);
    if (replaced.has(path.basename(file))) continue;
    if (fs.existsSync(file)) files.add(rel(file));
  }
  for (const c of current.cartridges || []) {
    const file = path.resolve(dir, c.path);
    if (fs.existsSync(file)) files.add(rel(file));
  }
  for (const pin of current.runtime_dependency_pins || []) {
    if (pin.path && fs.existsSync(path.join(ROOT, pin.path))) files.add(pin.path);
  }
  return [...files].sort();
}

export function compositions() {
  const out = [{ id: 'live', current: path.join(ROOT, 'atlas/current.json') }];
  const vdir = path.join(ROOT, 'atlas/v');
  for (const name of fs.readdirSync(vdir).sort()) {
    const current = path.join(vdir, name, 'current.json');
    if (fs.existsSync(current)) out.push({ id: name, current });
  }
  return out;
}

function metadataPaths(json, trail = [], out = new Set()) {
  if (Array.isArray(json)) json.forEach((v, i) => metadataPaths(v, [...trail, i], out));
  else if (json && typeof json === 'object') {
    for (const [k, v] of Object.entries(json)) {
      if (typeof v === 'string' && METADATA_KEYS.has(k) && v.startsWith('/gridatlas/')) out.add(v);
      else metadataPaths(v, [...trail, k], out);
    }
  }
  return out;
}

export function scanFile(file) {
  const text = read(path.join(ROOT, file));
  const findings = [];
  const lineOf = index => text.slice(0, index).split('\n').length;
  const isJson = file.endsWith('.json');
  const metadata = isJson ? metadataPaths(JSON.parse(text)) : new Set();
  // The loader reads only schema, shell and cartridge fields from a
  // composition; every other URL in it is a record, not a request.
  const record = file.endsWith('current.json');
  for (const m of text.matchAll(HOME_RE)) {
    findings.push({ file, line: lineOf(m.index), kind: record ? 'metadata' : 'home-absolute', value: m[0], json: isJson });
  }
  for (const m of text.matchAll(SIBLING_RE)) {
    findings.push({ file, line: lineOf(m.index), kind: record ? 'metadata' : 'root-sibling', value: m[2], json: isJson });
  }
  for (const m of text.matchAll(ROOT_RE)) {
    const value = m[2];
    const kind = metadata.has(value) ? 'metadata' : VIRTUAL_ROUTES.has(value) ? 'virtual-route' : 'root-gridatlas';
    findings.push({ file, line: lineOf(m.index), kind, value, json: isJson });
  }
  return findings;
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

export function inventory() {
  const runtime = new Map();
  for (const comp of compositions()) {
    for (const file of compositionFiles(comp.current)) {
      if (!runtime.has(file)) runtime.set(file, new Set());
      runtime.get(file).add(comp.id);
    }
  }
  for (const file of ['index.html', 'atlas/index.html']) {
    if (!runtime.has(file)) runtime.set(file, new Set());
    runtime.get(file).add('live');
  }
  const findings = [];
  for (const [file, comps] of runtime) {
    for (const f of scanFile(file)) findings.push({ ...f, compositions: [...comps].sort() });
  }
  const notLoaded = new Map();
  for (const full of walk(ROOT)) {
    const file = rel(full);
    if (runtime.has(file)) continue;
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
    if (text.includes('\u0000')) continue;
    if (!text.includes('ventusltd.github.io/gridatlas') && !/['"`]\/gridatlas\//.test(text)) continue;
    const group = file.split('/').slice(0, file.startsWith('atlas/') ? 2 : 1).join('/');
    notLoaded.set(group, (notLoaded.get(group) || 0) + 1);
  }
  return {
    runtime_files: runtime.size,
    findings,
    not_loaded: Object.fromEntries([...notLoaded].sort((a, b) => b[1] - a[1]))
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = inventory();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    const live = report.findings.filter(f => f.compositions.includes('live'));
    const byKind = rows => rows.reduce((m, f) => (m[f.kind] = (m[f.kind] || 0) + 1, m), {});
    console.log(`runtime files scanned: ${report.runtime_files}`);
    console.log(`findings in runtime files: ${report.findings.length}`, byKind(report.findings));
    console.log(`findings in the live composition: ${live.length}`, byKind(live));
    for (const f of live) console.log(`  live ${f.kind.padEnd(14)} ${f.file}:${f.line} ${f.value}`);
    const files = [...new Set(report.findings.filter(f => !f.compositions.includes('live')).map(f => f.file))].sort();
    console.log(`preview-only runtime files with findings: ${files.length}`);
    for (const file of files) console.log(`  ${file}`);
    console.log('not loaded at runtime (files mentioning the old address, by folder):');
    for (const [group, n] of Object.entries(report.not_loaded)) console.log(`  ${String(n).padStart(4)} ${group}`);
  }
}
