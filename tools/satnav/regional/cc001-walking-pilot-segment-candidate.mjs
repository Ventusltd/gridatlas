// SPDX-License-Identifier: Apache-2.0
import {openCc001Satnav} from './cc001-satnav-segment-candidate.mjs';

const MANIFEST = Object.freeze({
  url: 'https://raw.githubusercontent.com/Ventusltd/data-federation-map-for-globalgrid2050-all-repos/71025d235b72c3382b08753cff373a7007263dc1/data/federation_map/datasets/cc001-roads/generation=a9e6816c7a20/manifest.json',
  bytes: 65138,
  sha256: 'f8f374d3c04bfa97b3b3f1c63522b36ea4579b08080da4ea920709d79c18b48e',
});

export function createCc001WalkingPilot(crs) {
  if (!['EPSG:27700', 'EPSG:2157'].includes(crs)) throw new RangeError('Unsupported CC-001 pilot CRS');
  let engine;
  return async request => {
    if (request.mode !== 'walking' || request.objective !== 'shortest') {
      return {terminal: true, reason: 'unsupported-objective'};
    }
    const {signal} = request;
    signal?.throwIfAborted();
    if (!engine) {
      const {default: proj4} = await import('https://cdn.jsdelivr.net/npm/proj4@2.23.0/+esm');
      signal?.throwIfAborted();
      engine ??= await openCc001Satnav({manifest: MANIFEST, proj4, signal});
    }
    signal?.throwIfAborted();
    return engine.route({...request, crs});
  };
}
