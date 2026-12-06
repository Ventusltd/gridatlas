// SPDX-License-Identifier: Apache-2.0
// PILOTNAV V9.224 (M5 GANTRY-91), CONTRACT v1.3 sections 6 and 8: one MAP deep-link builder and one caveat set,
// shared with cosmic Pilot. Pure; no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createScreening, CAPTIONS, buildAtlasV9DeepLink, STRAIGHT_LINE_CAVEAT } from './screening.mjs';
import { ATLAS_DEEP_LINK_CONTRACT } from './vendor/pipelinenews-ce0a1a1/202609040044-atlas-pointer-deep-link.mjs';

const here = p => fileURLToPath(new URL(p, import.meta.url));
const FX = JSON.parse(fs.readFileSync(here('./fixtures/clevehill-lightning.json'), 'utf8'));
const SUBS = JSON.parse(fs.readFileSync(here('../../atlas/releases/202608300453-atlas-v9/data/grid_substations.geojson'), 'utf8')).features;

test('the Pipeline News builder is vendored byte-identical (pipelinenews@ce0a1a1, sha256 7ab16bbc)', () => {
  const raw = fs.readFileSync(here('./vendor/pipelinenews-ce0a1a1/202609040044-atlas-pointer-deep-link.mjs'));
  assert.equal(crypto.createHash('sha256').update(raw).digest('hex'), '7ab16bbc704324d177210dd45acd54a684018980df766bdebdd7689a0f7571ae');
  assert.equal(raw.length, 5847);
});

test('project links come from buildAtlasV9DeepLink, in the Pilot parameter order, byte for byte', () => {
  const S = createScreening({ substations: SUBS, solarProjects: FX.solar_subset.features || FX.solar_subset });
  const r = S.lightningContext(FX.flash, { radiusKm: 20, minimumKv: 132 });
  assert.equal(r.map_links.length, r.context.nearby_solar.length);
  assert.ok(r.map_links.length > 0, 'fixture has nearby solar');
  const order = ['repd_ref', 'project', 'technology', 'capacity_mw', 'latitude', 'longitude', 'zoom'];
  r.context.nearby_solar.forEach((p, i) => {
    const want = buildAtlasV9DeepLink({ repd_ref: p.repd_ref, name: p.name, technology: p.technology, capacity_mw: p.capacity_mw,
      latitude: p.location.lat, longitude: p.location.lon });
    assert.equal(r.map_links[i], want, p.repd_ref);
    if (want) {
      const u = new URL(want);
      assert.equal(u.origin + u.pathname, 'https://ventusltd.github.io/gridatlas/atlas/');
      assert.deepEqual([...u.searchParams.keys()], order, p.repd_ref);
    }
  });
  assert.ok(ATLAS_DEEP_LINK_CONTRACT, 'contract export present');
});

test('captions: Pilot lightning wording and the estate STRAIGHT_LINE_CAVEAT, never a zero claim', () => {
  assert.ok(CAPTIONS.lightning.startsWith('Optical flashes seen from orbit by the MTG Lightning Imager; not confirmed ground strikes.'));
  assert.ok(CAPTIONS.lightning.includes('not a surge-protection study'));
  assert.equal(CAPTIONS.distance, STRAIGHT_LINE_CAVEAT.distance);
  assert.equal(CAPTIONS.substation, STRAIGHT_LINE_CAVEAT.substation);
  assert.equal(CAPTIONS.coverage, STRAIGHT_LINE_CAVEAT.coverage);
  for (const k of ['unknownFeed', 'unknownEngine', 'noVoltage']) assert.match(CAPTIONS[k], /unknown|not 0|not zero/i, k);
});
