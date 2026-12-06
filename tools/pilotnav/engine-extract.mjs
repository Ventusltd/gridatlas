// SPDX-License-Identifier: Apache-2.0
// HOMING-46 test helper (not loaded by the app): runs the neon engine's OWN source for the substation measure in Node,
// so tests compare against the engine, not a re-implementation (the KUIPER-R05 "extract the inherited lexical code"
// pattern). Fails loudly if the source no longer has the expected shape.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ENGINE_PATH = 'atlas/modules/202612020205-secondary-neon-engine.js';

function slice(src, startMarker, endMarker, from = 0) {
  const start = src.indexOf(startMarker, from);
  if (start < 0) throw new Error(`engine source: marker not found: ${startMarker}`);
  const end = src.indexOf(endMarker, start);
  if (end < 0) throw new Error(`engine source: end marker not found after: ${startMarker}`);
  return { text: src.slice(start, end + endMarker.length), start };
}

export function loadEngineMeasure(root = fileURLToPath(new URL('../../', import.meta.url))) {
  const src = readFileSync(new URL(ENGINE_PATH, 'file://' + root.replace(/\/?$/, '/')), 'utf8');
  // 1. the shared compute block that defines globalThis.VentusGridCompute (its distanceKm is what nearestSubstations uses)
  const compute = slice(src, '/** Actual-computation receipts, shared by Node and browsers.', 'globalThis.VentusGridCompute = Object.freeze({ schema, distanceKm, createComputeObserver, describeComputeReceipt });');
  // The block is the file's first IIFE (its own distanceKm IIFE inside), closed right after the VentusGridCompute line.
  const head = src.indexOf('(() => {\n\'use strict\';\nconst distanceKm = (() => {');
  if (head < 0 || head > compute.start) throw new Error('engine source: compute block opener missing');
  const computeBlock = src.slice(head, src.indexOf('})();', compute.start + compute.text.length - 200) + 5);
  // 2. the link section's constants and functions
  const linkAnchor = src.indexOf('link.measure = { distanceKm, voltagesKv, representativePoint };');
  if (linkAnchor < 0) throw new Error('engine source: link.measure anchor missing');
  const vk = slice(src, '  function voltagesKv(properties) {', '\n    return out;\n  }', src.lastIndexOf('  function voltagesKv(properties) {', linkAnchor));
  const rp = slice(src, '  function representativePoint(geometry) {', '\n    return [x / ring.length, y / ring.length];\n  }', src.lastIndexOf('  function representativePoint(geometry) {', linkAnchor));
  const ns = slice(src, '  function nearestSubstations(lon, lat, subs) {', '\n    return result;\n  }', linkAnchor);
  const constant = name => {
    const m = src.match(new RegExp(`const ${name} = (\\d+);`));
    if (!m) throw new Error(`engine source: ${name} missing`);
    return Number(m[1]);
  };
  const body = `${computeBlock}\nconst MAX_LINK_KM = ${constant('MAX_LINK_KM')}; const LINK_COUNT = ${constant('LINK_COUNT')};\n${vk.text}\n${rp.text}\n${ns.text}\nreturn { voltagesKv, representativePoint, nearestSubstations, distanceKm: globalThis.VentusGridCompute.distanceKm, MAX_LINK_KM, LINK_COUNT };`;
  return Object.freeze(new Function(body)());
}
