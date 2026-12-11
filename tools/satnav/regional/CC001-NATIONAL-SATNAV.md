# CC-001 national SatNav candidate

This candidate reads the public ten-repository CC-001 generation using the existing GridAtlas VEDIC transport, exact lattice, road compiler, access handling, and graph search. Its public entry point is `openCc001Satnav` in `cc001-satnav.mjs`.

The application needs a trusted `{url, bytes, sha256}` descriptor for a commit-pinned federation manifest and a pinned Proj4js function. Supported inputs are WGS84 `[longitude, latitude]`, an explicit projected CRS (`EPSG:27700` or `EPSG:2157`), and a routing request for walking/shortest or driving/shortest or estimated fastest. For example:

```js
const {federation, route} = await openCc001Satnav({manifest, proj4});
const result = await route({
  crs: 'EPSG:27700',
  origin: [-1.2634793, 51.7497916],
  target: [-1.2636797, 51.7492306],
  mode: 'walking',
  objective: 'shortest',
  requestId: 'example',
  revision: 1,
  signal,
});
```

The manifest and coordinate-column indexes are verified before an exact VEDIC window is resolved. All parts of a selected cell must decode successfully before it can enter the graph. Fetch order uses the Kuiper integer Fibonacci phase and Vogel radius. It permutes the exact cell set and never changes coordinates, skips required cells, or justifies a route. The iterator bounds each transfer and discards the raw part after decoding. The candidate deduplicates exact canonical records across cells, composes the resident graph through existing topology and access handling, and rejects stale results and paths crossing missing or known quarantine cells.

A route request uses at most a 30 km square. It starts with a square around the endpoints with 128 m of padding on each side to keep dense local routes within the record limit. If topology, snapping or route containment requires more room, the provider retries with one cell of padding on each side. Each attempt verifies complete cells and enforces the record budget. Very dense requested areas, unresolved OSM restrictions, ambiguous node snaps, and paths outside the admitted window can return a terminal result. The producer's OSGB36 fallback uses a seven-parameter datum transform, and the tests compare both projected CRSs against its PyProj controls. The admission check does not certify access or full coverage. GitHub receives the identifiers of requested column and cell objects, which disclose the approximate requested area. Origin and destination coordinates are used in the client and are not submitted to a routing service.

## Native walking preview

From a full GridAtlas checkout, build and serve the preview locally.

```sh
node tools/satnav/regional/cc001-native-preview.mjs
node tools/satnav/serve.mjs 8873
```

Open `http://127.0.0.1:8873/atlas/v/cc001-national-satnav-preview/?routing-pilot=cc001` for EPSG:27700. Add `&cc001-crs=EPSG%3A2157` for Northern Ireland. Select one destination and Walking in the existing SatNav controls. The preview reuses the current map, route layer, GPS watch and recovery controller. It labels candidate paths with OpenStreetMap attribution and unverified coverage and access. The build writes its own preview directory and leaves the published composition untouched.

## Inherited sources

- Kuiper placement formula and the published comparison of the integer phase and Vogel construction. [Algorithm](https://github.com/Ventusltd/kuiper-belt/blob/b243e38d4964557458fcaf636fd8d49c799f91a6/index.html#L250-L251)
- GridAtlas VEDIC exact regional window, stream-size and SHA-256 witness, and conservative OSM route compiler. [GridAtlas source baseline](https://github.com/Ventusltd/gridatlas/tree/164521d6d2767aed167f0311522b005c9ea1e445/tools/vedic)
- Modular Star's bounded, hashed lookup shards and CVAA's version-pinned runtime endpoint checks informed the index and endpoint evidence. [Modular Star](https://github.com/Ventusltd/stars/tree/main/modular-star) · [Code Explorer](https://code.globalgrid2050.com/explore-code/)
- National road and pedestrian source © OpenStreetMap contributors, ODbL 1.0. [Attribution and licensing](https://www.openstreetmap.org/copyright)
