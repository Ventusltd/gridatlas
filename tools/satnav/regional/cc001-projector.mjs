// SPDX-License-Identifier: Apache-2.0
const CRS = {
  'EPSG:27700': '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
  'EPSG:2157': '+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +units=m',
};

// Matches the geometric definitions and offline datum operation used by the
// national PyProj producer. GB uses the seven-parameter OSGB36 transform.
export function createCc001Projector(proj4) {
  if (typeof proj4 !== 'function') throw new TypeError('Proj4js is required');
  const transform = new Map(Object.entries(CRS).map(([crs, definition]) => [
    crs, proj4('EPSG:4326', definition),
  ]));
  return (crs, point) => transform.get(crs)?.forward(point);
}
