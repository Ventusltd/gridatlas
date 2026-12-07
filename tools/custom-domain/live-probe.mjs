#!/usr/bin/env node
// Live address probe for the GridAtlas custom domain (read-only).
//
// For each data file that Drone View and GridAtlas read, on each of three
// addresses (the new custom domain, the old github.io address and the GitHub raw
// copy), this records what a browser on code.globalgrid2050.com would meet:
//   - HTTP status and every redirect hop (status, scheme, Location),
//   - Access-Control-Allow-Origin on every hop (a missing header on any hop
//     makes the browser refuse the whole chain),
//   - Accept-Ranges, content type and length on the final answer,
//   - a 1 KB range request (bytes=0-1023): status, Content-Range, bytes read,
//   - an OPTIONS preflight for the Range header (DuckDB sends one on Parquet),
//   - the HTTPS certificate of each host (valid, issuer, expiry, name match),
//   - whether plain http:// on the new host is sent to https:// ("Enforce HTTPS").
// It prints one Markdown table (also written to $GITHUB_STEP_SUMMARY when set)
// and a JSON report. Anything not measured prints as "unknown", never as a pass.
//
// Exit codes: 0 the new host passes; 1 it fails (not HTTPS 200 without redirect,
// or no CORS header, or no byte ranges, or a bad certificate); 2 the probe could
// not measure the new host (it gave no answer at all, e.g. a sandbox without
// network, or DNS not resolving). 1 and 2 both fail a CI job.
//
// Usage:
//   node tools/custom-domain/live-probe.mjs [--report work/live-probe.json]
//        [--markdown work/live-probe.md] [--origin https://code.globalgrid2050.com]
//        [--urls extra.json] [--timeout-ms 20000]
//   node tools/custom-domain/live-probe.mjs --self-test     # local fake hosts, no network
//
// --urls takes a JSON file of extra absolute URLs: an array of strings, or of
// objects with a "url" field, or an object with such an array under "urls" or
// "requests" (the shape of the Drone View live smoke URL list).
//
// Standard library only. Read-only: GET, HEAD-equivalent ranges and OPTIONS.

import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOSTS = Object.freeze([
  { id: 'new', label: 'new host (custom domain)', base: 'https://gridatlas.globalgrid2050.com/', must: true },
  { id: 'old', label: 'old host (github.io)', base: 'https://ventusltd.github.io/gridatlas/', must: false },
  { id: 'raw', label: 'raw copy (raw.githubusercontent.com, main)', base: 'https://raw.githubusercontent.com/Ventusltd/gridatlas/main/', must: false, pages: false },
]);

// Paths relative to the GridAtlas root. Sources: cosmic tools/explore/theme
// pilot-grid.js, pilot-graph.js, pilot-subfind.js, pilot-vicinity.js,
// pilot-lightning.js (REL atlas-v9 release), pilot-repd.js (registry
// 202611132345), and the GridAtlas lightning and offtakers cartridges (REPD
// manifest and Parquet 202608290716 and 202611132345, offtakers geojson).
export const FILES = Object.freeze([
  { path: 'atlas/', kind: 'page' },
  { path: 'atlas/current.json', kind: 'json' },
  { path: 'atlas/releases/202608300453-atlas-v9/data/grid_400kv.geojson', kind: 'release data' },
  { path: 'atlas/releases/202608300453-atlas-v9/data/grid_275kv.geojson', kind: 'release data' },
  { path: 'atlas/releases/202608300453-atlas-v9/data/grid_132kv.geojson', kind: 'release data' },
  { path: 'atlas/releases/202608300453-atlas-v9/data/grid_66kv.geojson', kind: 'release data' },
  { path: 'atlas/releases/202608300453-atlas-v9/data/grid_substations.geojson', kind: 'release data' },
  { path: 'data/repd_browser_registry_202611132345.json', kind: 'json' },
  { path: 'data/repd_v9_manifest_202608290716.json', kind: 'json' },
  { path: 'data/repd_projects_202608290716.parquet', kind: 'parquet' },
  { path: 'data/repd_v9_manifest_202611132345.json', kind: 'json' },
  { path: 'data/repd_projects_202611132345.parquet', kind: 'parquet' },
  { path: 'data/offtakers_filtered_202610292000.geojson', kind: 'geojson' },
]);

const U = 'unknown';

function parseArgs(argv) {
  const o = { origin: 'https://code.globalgrid2050.com', timeoutMs: 20000, report: null, markdown: null, urls: null, selfTest: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => { const v = argv[i + 1]; i += 1; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === '--origin') o.origin = next();
    else if (a === '--timeout-ms') o.timeoutMs = Number(next());
    else if (a === '--report') o.report = next();
    else if (a === '--markdown') o.markdown = next();
    else if (a === '--urls') o.urls = next();
    else if (a === '--self-test') o.selfTest = true;
    else if (a === '--help' || a === '-h') { process.stdout.write(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n') + '\n'); process.exit(0); }
    else throw new Error(`unknown argument ${a}`);
  }
  return o;
}

// One request, no redirect following. Resolves { status, headers, bytes } or
// { error }. Reads at most maxBytes of the body, then stops.
export function request(url, { method = 'GET', headers = {}, timeoutMs = 20000, maxBytes = 2048 } = {}) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch (e) { resolve({ error: `bad URL ${url}` }); return; }
    const mod = u.protocol === 'https:' ? https : u.protocol === 'http:' ? http : null;
    if (!mod) { resolve({ error: `unsupported scheme ${u.protocol}` }); return; }
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const req = mod.request(u, { method, headers: { 'user-agent': 'gridatlas-live-probe/1', ...headers }, agent: false }, (res) => {
      let bytes = 0;
      res.on('data', (c) => {
        bytes += c.length;
        if (bytes >= maxBytes) { finish({ status: res.statusCode, headers: res.headers, bytes, truncated: true }); res.destroy(); }
      });
      res.on('end', () => finish({ status: res.statusCode, headers: res.headers, bytes, truncated: false }));
      res.on('error', (e) => finish({ status: res.statusCode, headers: res.headers, bytes, error: e.message }));
    });
    const timer = setTimeout(() => { finish({ error: `timeout after ${timeoutMs} ms` }); req.destroy(); }, timeoutMs);
    req.on('error', (e) => finish({ error: e.code ? `${e.code} ${e.message}` : e.message }));
    req.end();
  });
}

// Follows redirects by hand so every hop is recorded.
export async function follow(url, { origin, timeoutMs, maxHops = 10, headers = {} }) {
  const hops = [];
  let cur = url;
  for (let i = 0; i <= maxHops; i += 1) {
    const r = await request(cur, { headers: { origin, ...headers }, timeoutMs });
    const scheme = (() => { try { return new URL(cur).protocol.replace(':', ''); } catch { return U; } })();
    if (r.error && r.status === undefined) { hops.push({ url: cur, scheme, error: r.error }); return { hops, final: hops[hops.length - 1] }; }
    const h = r.headers || {};
    const hop = {
      url: cur, scheme, status: r.status,
      acao: h['access-control-allow-origin'] ?? null,
      location: h.location ?? null,
      acceptRanges: h['accept-ranges'] ?? null,
      contentType: h['content-type'] ?? null,
      contentLength: h['content-length'] ?? null,
      contentRange: h['content-range'] ?? null,
      expose: h['access-control-expose-headers'] ?? null,
      bytes: r.bytes,
    };
    hops.push(hop);
    if (r.status >= 300 && r.status < 400 && hop.location) {
      try { cur = new URL(hop.location, cur).href; } catch { hop.error = `bad Location ${hop.location}`; break; }
      continue;
    }
    break;
  }
  return { hops, final: hops[hops.length - 1] };
}

export function certificate(host, { port = 443, timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false }, () => {
      const c = sock.getPeerCertificate();
      const now = Date.now();
      const from = c && c.valid_from ? Date.parse(c.valid_from) : NaN;
      const to = c && c.valid_to ? Date.parse(c.valid_to) : NaN;
      const nameErr = c && c.subject ? tls.checkServerIdentity(host, c) : new Error('no certificate');
      finish({
        host,
        authorized: sock.authorized,
        authorizationError: sock.authorizationError ? String(sock.authorizationError) : null,
        nameMatches: !nameErr,
        subject: c && c.subject ? c.subject.CN || null : null,
        issuer: c && c.issuer ? [c.issuer.O, c.issuer.CN].filter(Boolean).join(' / ') : null,
        validFrom: c && c.valid_from || null,
        validTo: c && c.valid_to || null,
        inDate: Number.isFinite(from) && Number.isFinite(to) ? now >= from && now <= to : null,
        daysLeft: Number.isFinite(to) ? Math.floor((to - now) / 86400000) : null,
      });
      sock.end();
    });
    const timer = setTimeout(() => { finish({ host, error: `timeout after ${timeoutMs} ms` }); sock.destroy(); }, timeoutMs);
    sock.on('error', (e) => finish({ host, error: e.code ? `${e.code} ${e.message}` : e.message }));
  });
}

function acaoOk(v, origin) { return v === '*' || v === origin; }

export async function probeUrl(url, { origin, timeoutMs }) {
  const get = await follow(url, { origin, timeoutMs });
  const f = get.final;
  const row = { url, hops: get.hops };
  row.reached = !!(f && f.status !== undefined);
  row.finalUrl = f ? f.url : null;
  row.status = f && f.status !== undefined ? f.status : null;
  row.error = f && f.error ? f.error : null;
  row.redirected = get.hops.length > 1;
  row.crossOriginRedirect = get.hops.length > 1 && (() => { try { return new URL(f.url).origin !== new URL(url).origin; } catch { return null; } })();
  row.allHttps = get.hops.every((h) => h.scheme === 'https');
  row.corsEveryHop = row.reached ? get.hops.every((h) => acaoOk(h.acao, origin)) : null;
  row.acaoFinal = f && row.reached ? f.acao : null;
  row.acceptRanges = f && row.reached ? f.acceptRanges : null;
  row.contentType = f && row.reached ? f.contentType : null;
  row.contentLength = f && row.reached ? f.contentLength : null;
  // 1 KB range request on the final address (what DuckDB and range readers do).
  if (row.reached && row.status === 200) {
    const r = await request(row.finalUrl, { headers: { origin, range: 'bytes=0-1023' }, timeoutMs, maxBytes: 4096 });
    row.range = r.error && r.status === undefined
      ? { error: r.error }
      : { status: r.status, contentRange: r.headers['content-range'] ?? null, bytes: r.bytes, acao: r.headers['access-control-allow-origin'] ?? null, expose: r.headers['access-control-expose-headers'] ?? null };
    const p = await request(row.finalUrl, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'range' }, timeoutMs, maxBytes: 1024 });
    row.preflight = p.error && p.status === undefined
      ? { error: p.error }
      : { status: p.status, acao: p.headers['access-control-allow-origin'] ?? null, allowHeaders: p.headers['access-control-allow-headers'] ?? null };
  } else {
    row.range = null;
    row.preflight = null;
  }
  return row;
}

// What a browser fetch from `origin` would do with this row.
export function verdict(row, origin, { allowHttp = false } = {}) {
  if (!row.reached) return { ok: false, reason: `no answer (${row.error || U})` };
  if (!row.allHttps && !allowHttp) return { ok: false, reason: 'a hop is plain http' };
  if (row.corsEveryHop === false) {
    const bad = row.hops.find((h) => !acaoOk(h.acao, origin));
    return { ok: false, reason: `no CORS header on ${row.hops.length > 1 ? `hop ${row.hops.indexOf(bad) + 1} (${bad.status})` : 'the answer'}` };
  }
  if (row.status !== 200) return { ok: false, reason: `HTTP ${row.status}` };
  const rangeOk = row.range && row.range.status === 206;
  if (!rangeOk) return { ok: false, reason: row.range && row.range.status ? `range answered ${row.range.status}, not 206` : 'range request failed' };
  if (row.redirected) return { ok: true, reason: `works through ${row.hops.length - 1} redirect(s)${row.crossOriginRedirect ? ' across origins' : ''}` };
  return { ok: true, reason: 'ok' };
}

// The new host must answer 200 directly (no redirect), over HTTPS, with CORS and ranges.
export function strictNewHost(row, origin, opts = {}) {
  const v = verdict(row, origin, opts);
  if (!v.ok) return v;
  if (row.redirected) return { ok: false, reason: 'redirects (the new host must answer 200 directly)' };
  if (row.range && row.range.acao !== undefined && !acaoOk(row.range.acao, origin)) return { ok: false, reason: 'range answer has no CORS header' };
  return v;
}

function cell(v) {
  if (v === null || v === undefined || v === '') return U;
  return String(v).replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function chain(row) {
  return row.hops.map((h) => (h.error ? `${h.scheme} error` : `${h.status} ${h.scheme}`)).join(' > ');
}
function acaoChain(row) {
  return row.hops.map((h) => (h.error ? U : h.acao === null ? 'none' : h.acao)).join(' > ');
}
function rangeCell(row) {
  if (!row.range) return U;
  if (row.range.error) return `error: ${row.range.error}`;
  return `${row.range.status}${row.range.contentRange ? ` ${row.range.contentRange}` : ''}, ${row.range.bytes} B`;
}
function preflightCell(row) {
  if (!row.preflight) return U;
  if (row.preflight.error) return `error: ${row.preflight.error}`;
  return `${row.preflight.status}, allow-origin ${row.preflight.acao ?? 'none'}, allow-headers ${row.preflight.allowHeaders ?? 'none'}`;
}
function certCell(c) {
  if (!c) return U;
  if (c.error) return `error: ${c.error}`;
  if (c.scheme === 'http') return 'n/a (http)';
  const ok = c.authorized && c.nameMatches && c.inDate;
  return `${ok ? 'valid' : 'INVALID'}: ${c.subject ?? U}, ${c.issuer ?? U}, to ${c.validTo ?? U} (${c.daysLeft ?? U} d)${c.authorizationError ? `, ${c.authorizationError}` : ''}${c.nameMatches === false ? ', name mismatch' : ''}`;
}

export function renderMarkdown(rep) {
  const L = [];
  L.push(`### GridAtlas live address probe`);
  L.push('');
  L.push(`Run ${rep.when} from ${rep.runner}. Origin sent: \`${rep.origin}\`. Read-only. "unknown" means not measured.`);
  L.push('');
  L.push(`**Result: ${rep.result}** - ${rep.summary}`);
  L.push('');
  L.push('#### Certificates and HTTPS');
  L.push('');
  L.push('| Address | Certificate |');
  L.push('|---|---|');
  for (const h of rep.hosts) L.push(`| ${cell(h.label)} \`${cell(h.base)}\` | ${certCell(h.cert)} |`);
  L.push(`| plain http on the new host | ${rep.httpUpgrade ? cell(rep.httpUpgrade.text) : U} |`);
  L.push('');
  L.push('#### Files');
  L.push('');
  L.push('| Address | File | Status | Final URL | Redirect chain | Access-Control-Allow-Origin per hop | Accept-Ranges | 1 KB range | Range preflight | Content-Type | Verdict |');
  L.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rep.rows) {
    L.push(`| ${cell(r.host)} | \`${cell(r.file)}\` | ${cell(r.status ?? (r.error ? `error: ${r.error}` : null))} | ${cell(r.finalUrl)} | ${cell(chain(r))} | ${cell(acaoChain(r))} | ${cell(r.acceptRanges)} | ${cell(rangeCell(r))} | ${cell(preflightCell(r))} | ${cell(r.contentType)} | ${r.verdict.ok ? 'OK' : 'FAIL'}: ${cell(r.verdict.reason)} |`);
  }
  L.push('');
  L.push('Verdict = what a browser fetch from the origin above would do. The new host must answer HTTPS 200 directly with CORS and byte ranges; the other two addresses are reported, not required.');
  return L.join('\n') + '\n';
}

export async function runProbe({ hosts = HOSTS, files = FILES, extraUrls = [], origin, timeoutMs, checkCert = true, allowHttp = false, httpUpgradeUrl = 'http://gridatlas.globalgrid2050.com/atlas/' }) {
  const rep = { when: new Date().toISOString(), runner: process.env.GITHUB_ACTIONS ? `GitHub Actions (${process.env.RUNNER_OS || U})` : 'local', origin, hosts: [], rows: [] };
  for (const h of hosts) {
    const u = new URL(h.base);
    const cert = u.protocol === 'https:' && checkCert ? await certificate(u.hostname, { port: Number(u.port) || 443, timeoutMs }) : { scheme: 'http' };
    rep.hosts.push({ ...h, cert });
  }
  if (httpUpgradeUrl) {
    const up = await follow(httpUpgradeUrl, { origin, timeoutMs, maxHops: 3 });
    const first = up.hops[0];
    const text = !first || first.error ? `no answer (${first ? first.error : U})`
      : first.status >= 300 && first.status < 400 && first.location && first.location.startsWith('https://') ? `${first.status} to ${first.location} (HTTPS enforced)`
        : `${first.status}${first.location ? ` to ${first.location}` : ''} (HTTPS NOT enforced: plain http is served)`;
    rep.httpUpgrade = { url: httpUpgradeUrl, hops: up.hops, text, enforced: !!(first && first.location && first.location.startsWith('https://')) };
  }
  for (const h of hosts) {
    for (const f of files) {
      if (f.kind === 'page' && h.pages === false) continue; // raw serves files, not directory pages
      const row = await probeUrl(h.base + f.path, { origin, timeoutMs });
      row.host = h.id; row.file = f.path; row.kind = f.kind;
      row.verdict = h.must ? strictNewHost(row, origin, { allowHttp }) : verdict(row, origin, { allowHttp });
      rep.rows.push(row);
    }
  }
  for (const url of extraUrls) {
    const row = await probeUrl(url, { origin, timeoutMs });
    row.host = 'extra'; row.file = url; row.kind = 'extra';
    row.verdict = verdict(row, origin, { allowHttp });
    rep.rows.push(row);
  }
  const must = hosts.filter((h) => h.must).map((h) => h.id);
  const mustRows = rep.rows.filter((r) => must.includes(r.host));
  const certBad = rep.hosts.filter((h) => h.must && h.cert && !h.cert.scheme && !(h.cert.authorized && h.cert.nameMatches && h.cert.inDate));
  // Nothing from the new host answered at all (no file, no certificate): that is not a measurement, so exit 2.
  const reachedAny = mustRows.some((r) => r.reached) || rep.hosts.some((h) => h.must && h.cert && !h.cert.error && !h.cert.scheme);
  const failed = mustRows.filter((r) => !r.verdict.ok);
  if (!reachedAny) { rep.result = 'COULD NOT RUN'; rep.exit = 2; rep.summary = 'the new host did not answer from here at all (see the errors below); nothing on it was measured, so nothing passes.'; }
  else if (failed.length || certBad.length) {
    rep.result = 'FAIL'; rep.exit = 1;
    rep.summary = [failed.length ? `${failed.length} of ${mustRows.length} files on the new host fail` : null, certBad.length ? 'the new host certificate is not valid' : null].filter(Boolean).join('; ') + '.';
  } else { rep.result = 'PASS'; rep.exit = 0; rep.summary = `all ${mustRows.length} files on the new host answer HTTPS 200 directly with CORS and byte ranges.`; }
  if (rep.httpUpgrade && rep.httpUpgrade.hops[0] && rep.httpUpgrade.hops[0].error) rep.summary += ' Whether plain http on the new host is sent to https: unknown (no answer).';
  else if (rep.httpUpgrade && !rep.httpUpgrade.enforced) rep.summary += ' Plain http on the new host is not sent to https (owner: tick "Enforce HTTPS" in the Pages settings).';
  return rep;
}

function loadExtraUrls(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const arr = Array.isArray(j) ? j : (j.urls || j.requests || []);
  return arr.map((x) => (typeof x === 'string' ? x : x && x.url)).filter((x) => typeof x === 'string' && /^https?:\/\//.test(x));
}

// ---- self-test: local fake hosts, no network -------------------------------
async function selfTest() {
  const ORIGIN = 'https://code.globalgrid2050.com';
  const body = Buffer.alloc(3000, 0x61);
  const servers = [];
  const listen = (handler) => new Promise((res) => { const s = http.createServer(handler); s.listen(0, '127.0.0.1', () => { servers.push(s); res(`http://127.0.0.1:${s.address().port}/`); }); });
  const serve = (req, res, { cors = true, ranges = true } = {}) => {
    const h = { 'content-type': 'application/octet-stream' };
    if (cors) { h['access-control-allow-origin'] = '*'; h['access-control-allow-headers'] = 'range'; h['access-control-expose-headers'] = 'content-range, content-length'; }
    if (req.method === 'OPTIONS') { res.writeHead(204, h); res.end(); return; }
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '');
    if (ranges) h['accept-ranges'] = 'bytes';
    if (m && ranges) { const a = Number(m[1]); const b = Math.min(Number(m[2]), body.length - 1); res.writeHead(206, { ...h, 'content-range': `bytes ${a}-${b}/${body.length}`, 'content-length': b - a + 1 }); res.end(body.subarray(a, b + 1)); return; }
    res.writeHead(200, { ...h, 'content-length': body.length }); res.end(body);
  };
  const healthy = await listen((q, s) => serve(q, s));
  const noCors = await listen((q, s) => serve(q, s, { cors: false }));
  const noRanges = await listen((q, s) => serve(q, s, { ranges: false }));
  const missing = await listen((q, s) => { s.writeHead(404, { 'access-control-allow-origin': '*' }); s.end('nope'); });
  // Redirects to another origin with no CORS header on the 301 itself (what github.io does).
  const redirect = await listen((q, s) => { s.writeHead(301, { location: healthy + q.url.slice(1) }); s.end(); });
  // Same-origin-preserving redirect with CORS on the hop: works, but not allowed for the new host.
  const corsRedirect = await listen((q, s) => { s.writeHead(301, { location: healthy + q.url.slice(1), 'access-control-allow-origin': '*' }); s.end(); });
  const dead = 'http://127.0.0.1:9/';
  const cases = [
    ['healthy', healthy, true, true, 'ok'],
    ['missing CORS header', noCors, true, false, 'no CORS header'],
    ['no byte ranges', noRanges, true, false, 'not 206'],
    ['404', missing, true, false, 'HTTP 404'],
    ['cross-origin redirect without CORS on the hop', redirect, true, false, 'no CORS header on hop 1'],
    ['redirect with CORS, new host', corsRedirect, true, false, 'redirects'],
    ['redirect with CORS, other host', corsRedirect, false, true, 'works through 1 redirect'],
    ['no answer', dead, true, false, 'no answer'],
  ];
  let failures = 0;
  for (const [name, base, must, wantOk, wantReason] of cases) {
    const rep = await runProbe({ hosts: [{ id: name, label: name, base, must }], files: [{ path: 'data/x.parquet', kind: 'parquet' }], origin: ORIGIN, timeoutMs: 3000, checkCert: false, allowHttp: true, httpUpgradeUrl: null });
    const r = rep.rows[0];
    const ok = r.verdict.ok === wantOk && r.verdict.reason.includes(wantReason);
    if (!ok) failures += 1;
    process.stdout.write(`${ok ? 'PASS' : 'FAIL'} ${name}: verdict ${r.verdict.ok ? 'OK' : 'FAIL'} "${r.verdict.reason}" (want ${wantOk ? 'OK' : 'FAIL'} "${wantReason}")\n`);
  }
  const plain = await runProbe({ hosts: [{ id: 'new', label: 'new', base: healthy, must: true }], files: [{ path: 'a', kind: 'x' }], origin: ORIGIN, timeoutMs: 3000, checkCert: false, httpUpgradeUrl: null });
  const pl = plain.rows[0].verdict.reason === 'a hop is plain http' && plain.exit === 1; if (!pl) failures += 1;
  process.stdout.write(`${pl ? 'PASS' : 'FAIL'} plain http counts as a failure outside the self-test: "${plain.rows[0].verdict.reason}", exit ${plain.exit}\n`);
  // Whole-run exit codes: all dead gives 2 (could not run), never a pass.
  const deadRun = await runProbe({ hosts: [{ id: 'new', label: 'new', base: dead, must: true }], files: [{ path: 'a', kind: 'x' }], origin: ORIGIN, timeoutMs: 2000, checkCert: false, allowHttp: true, httpUpgradeUrl: null });
  const d = deadRun.exit === 2; if (!d) failures += 1;
  process.stdout.write(`${d ? 'PASS' : 'FAIL'} nothing reachable: exit ${deadRun.exit} (want 2)\n`);
  const goodRun = await runProbe({ hosts: [{ id: 'new', label: 'new', base: healthy, must: true }, { id: 'old', label: 'old', base: redirect, must: false }], files: [{ path: 'a', kind: 'x' }], origin: ORIGIN, timeoutMs: 3000, checkCert: false, allowHttp: true, httpUpgradeUrl: null });
  const g = goodRun.exit === 0 && renderMarkdown(goodRun).includes('| new |'); if (!g) failures += 1;
  process.stdout.write(`${g ? 'PASS' : 'FAIL'} healthy new host, broken old host: exit ${goodRun.exit} (want 0), table rendered\n`);
  const badRun = await runProbe({ hosts: [{ id: 'new', label: 'new', base: noCors, must: true }], files: [{ path: 'a', kind: 'x' }], origin: ORIGIN, timeoutMs: 3000, checkCert: false, allowHttp: true, httpUpgradeUrl: null });
  const b = badRun.exit === 1; if (!b) failures += 1;
  process.stdout.write(`${b ? 'PASS' : 'FAIL'} new host without CORS: exit ${badRun.exit} (want 1)\n`);
  for (const s of servers) s.close();
  process.stdout.write(`self-test: ${failures === 0 ? 'all passed' : `${failures} failed`}\n`);
  return failures === 0 ? 0 : 1;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.selfTest) { process.exitCode = await selfTest(); return; }
  const extraUrls = o.urls ? loadExtraUrls(o.urls) : [];
  const rep = await runProbe({ origin: o.origin, timeoutMs: o.timeoutMs, extraUrls });
  const md = renderMarkdown(rep);
  process.stdout.write(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  for (const [p, data] of [[o.report, JSON.stringify(rep, null, 2) + '\n'], [o.markdown, md]]) {
    if (!p) continue;
    fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true });
    fs.writeFileSync(p, data);
  }
  process.exitCode = rep.exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { process.stderr.write(`live-probe: ${e && e.stack || e}\n`); process.exitCode = 2; });
}
