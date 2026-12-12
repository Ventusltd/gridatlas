// SPDX-License-Identifier: Apache-2.0
import {openCc001Federation} from './cc001-federation-provider.mjs';
import {createCc001Projector} from './cc001-projector.mjs';
import {createCc001RouteProvider} from './cc001-route-provider-segment-candidate.mjs';
import {distanceKm} from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';

// The caller supplies the Proj4js function and an immutable manifest descriptor.
export async function openCc001Satnav({manifest, proj4, fetcher, signal} = {}) {
  const project = createCc001Projector(proj4);
  const federation = await openCc001Federation({manifest, fetcher, signal});
  const route = createCc001RouteProvider({federation, maths: {distanceKm}, project});
  return Object.freeze({federation, route});
}
