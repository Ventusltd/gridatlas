#!/usr/bin/env node
// Canonical digest of a WMM .COF coefficient file.
// Usage: node canonical-digest.mjs <path-to-COF>
// Canonical form: one line per coefficient row, "n m g h gdot hdot", each number
// in shortest round-trip decimal (JS Number -> String), -0 -> 0, LF-joined with a
// trailing LF. Header line and 9999 terminator lines are excluded.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const path = process.argv[2];
if (!path) {
  console.error('usage: node canonical-digest.mjs <COF file>');
  process.exit(2);
}
const raw = readFileSync(path);
const text = raw.toString('latin1');
const lines = text.split(/\r\n|\r|\n/);

const norm = (s) => {
  const v = Number(s);
  if (!Number.isFinite(v)) throw new Error(`bad number: ${s}`);
  return Object.is(v, -0) ? '0' : String(v);
};

let header = null;
const rows = [];
for (const line of lines) {
  const t = line.trim();
  if (t === '') continue;
  if (/^9{4,}$/.test(t)) continue; // terminator line(s)
  const f = t.split(/[ \t]+/);
  if (header === null && f.length === 3) { header = t.replace(/[ \t]+/g, ' '); continue; }
  if (f.length !== 6) throw new Error(`unexpected line (${f.length} fields): ${JSON.stringify(line)}`);
  rows.push(f.map(norm).join(' '));
}

const canonical = rows.join('\n') + '\n';
const sha = (b) => createHash('sha256').update(b).digest('hex');
console.log(`file:              ${path}`);
console.log(`header:            ${header ?? '(none)'}`);
console.log(`rows:              ${rows.length}`);
console.log(`raw-bytes sha256:  ${sha(raw)}`);
console.log(`canonical sha256:  ${sha(canonical)}`);
if (rows.length !== 90) { console.error(`WARNING: expected 90 rows, got ${rows.length}`); process.exitCode = 1; }
