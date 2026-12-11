# CC-001 Turn 14 — London walking payload experiment

Independent work by Dot, inheriting RN08–13, Codex 12.6, and the VEDIC, Kuiper and federation teams. Source road data: © OpenStreetMap contributors, ODbL 1.0. Public map coordinates; no user location or GPS history. No production or app integration changes.

## Reproduce

Use Node 24 and GridAtlas base `ccd2f41a1a3be4c6e98ae9b36de9e905f7778bdf`. Run these scripts from the GridAtlas checkout **root** (copy them there from this fixture if needed). The Codex patches are not required: the test imports only the inherited federation, projection and walking graph modules.

```sh
npm ci --ignore-scripts
node rn14-acquire.mjs /tmp/cc001-rn14-data
node rn14-walk.mjs /tmp/cc001-rn14-data > rn14-observed.json
cmp rn14-result.json rn14-observed.json
```

The acquire script verifies the pinned federation manifest and each immutable cell payload through GridAtlas's production-format verifier, and stores SHA-256 for decoded snapshots. The result lists exact input URLs, SHAs, matched edge IDs and the route-only GeoJSON. The latter is the planned line to draw over the existing map, not a renderer test.

## Paired result

Four complete 2,048 m cells: 2,743,323 road payload bytes, 111,463 decoded canonical source rows.
Same precompiled walking-edge encoding in 2,048 m chunks: 2,362,801 gzip bytes, 121,453 decoded directional edge records including duplicated boundary edges.
200 m local buffer plus a 100 m-per-side corridor on an 832.284 m route (under the 1 km lookahead): 39 selected 128 m chunks, 82,400 gzip bytes and 4,250 edge records. At 100 m local radius: 31 chunks, 52,570 bytes and 2,692 records, same route and reroute. At 50 m, the coarse selection of 128 m chunks was identical to the 100 m case.

The fixture followed an intentional wrong turn from a route junction, snapped the exact observed test node, verified that the incoming edge permits the first recovery turn, and reproduced the full-graph 830.491 m reroute by exact directed edge sequence across both a 128 m and a 2,048 m boundary. Original OSM way/node IDs and inherited walking rules were preserved. The corridor selects tiles conservatively using rectangles expanded around individual route segments; it is not exact geometric clipping. Selection counts the union across initial and wrong-turn scenarios and decodes shared chunks once.

## Decision and limits

Test 100 m as the walking default candidate, retaining 200 m or graph-connected alternatives at complex/missed junctions. One exact-node London case does not establish noisy GPS or broad coverage. This was an offline gzip/JSON decode and routing test, not a browser PSS, network-latency or visual test. Byte totals exclude manifest/index bytes, HTTP framing and cancellation overhead. Raw Parquet rows and precompiled directional edge records are different units; the identical-codec comparison separates the chunk-size effect. Thirty-one single-shard HTTP requests may be too many: the next test should pack chunks into a small number of independently decodable responses and measure actual transport, frame continuity and peak Linux browser PSS against 192 MiB.
