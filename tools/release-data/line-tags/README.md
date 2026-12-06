# Line and cable placement tags (side files for the atlas-v9 line files)

Public data snapshot, not live. Contains OpenStreetMap data (c) OpenStreetMap
contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright); the files in
`data/line-tags/<stamp>/` are ODbL derivative databases. The tool itself is
covered by the repository licence (Apache-2.0, see `NOTICE`).

## What it answers

For every line section in `atlas/releases/202608300453-atlas-v9/data/grid_<kv>kv.geojson`
(66, 132, 220, 275 and 400 kV): how OpenStreetMap maps it, overhead line or cable,
with the placement tags exactly as mapped. The atlas-v9 files dropped those tags;
the GridAtlas v7 files (`Ventusltd/globalgrid2050@bec6cdd6`, `repd_grid_atlasv7/data`)
kept them, feature for feature in the same order.

## Schema (`gridatlas.line-tags.v1`)

One file per line file, `grid_<kv>kv.tags.json`, plus `manifest.json`.

- `applies_to`: the line file's path, git blob, sha256 and feature count. A
  consumer uses the rows only when its copy of the line file has that sha256.
- `fields`: `row, osm_id, power, location, tunnel, layer, cables, circuits, ref, placement`.
- `rows`: one array per feature; `row` is the feature's 0-based index in the line file.
- Every value is a string. `"unknown"` means the source has no such tag. It is
  never a default and never a guess. (One mapped `ref` value is the word
  `Unknown`, capital U, as written by the mapper.)
- `osm_id`: `"way/<n>"`, or `"unknown"`. The v7 extractor
  (`repd_grid_atlasv7/scripts/fetch_grid_datav6.py`) did not keep element ids, so in
  release 202612061840 every row is `"unknown"`.
- `placement`: the `power` tag renamed, nothing else: `line` gives `overhead`,
  `cable` gives `cable`, anything else gives `unknown`. It is never derived from
  voltage, operator, `location` or geometry.
- `disagreements`: rows where `location` contradicts `power` (a `power=line`
  mapped `location=underground`, `underwater` or `tunnel`, or a `power=cable`
  mapped `overground`, `overhead`, `surface` or `bridge`). They are listed, not
  resolved; both tags are in the row as mapped.
- `counts`: how many rows carry each value of each tag, `"unknown"` included.

Voltage, operator and name are already in the line file and are not repeated;
the build compares them instead.

## Build, check, test

    python3 tools/release-data/line-tags/build.py --v7-repo <clone of Ventusltd/globalgrid2050> --out data/line-tags/<stamp>
    python3 tools/release-data/line-tags/build.py --v7-repo <clone> --check data/line-tags/202612061840
    GLOBALGRID2050_REPO=<clone> python3 -m unittest -v tools/release-data/line-tags/test_build.py

The build stops, writing nothing, if a pinned blob differs, if the two files
hold different numbers of features, if voltage or name differ on any row, or if
an end point moved more than 0.002 degrees. `--out` refuses a directory that is
not empty: a release is added, never rewritten.

## Element ids in a later release

A machine that can reach the Overpass API can supply ids. Run the v7 query with
`out geom;` (it returns element ids) for each voltage, save the raw JSON as
`grid_<kv>kv.overpass.json` in one directory, and build a new dated release with
`--osm-ids <dir>`. A row gets `way/<n>` only when exactly one way in that JSON
has the same `power` and `voltage` tags and the same node coordinates as the v7
feature, and no other v7 feature shares them; every other row stays `"unknown"`.
Ways edited since the v7 extract will not match and stay `"unknown"`. The lasting
fix is upstream: the extractor should keep `element["id"]`.

## Mapped points of overhead sections (`gridatlas.line-points.v1`)

`data/line-points/<stamp>/grid_<kv>kv.points.json`, built by `points.py`, uses
the same join, the same pinned blobs and the same row numbers. It holds one row
for every section whose `power` tag is `line` (placement `overhead`); cables and
untagged rows are not listed. Each row carries that section's points in order,
as the v7 source has them:
`[row, lon0, lat0, dlon1, dlat1, ...]`, integers in units of 1e-7 degree (WGS84).
The first pair is absolute and every later pair is the difference from the point
before. This is lossless: the source has no more than 7 decimals. A row that is
`[row, "unknown"]` has no usable geometry in the source.

What a point is: a mapped vertex (node) of an OpenStreetMap way tagged
`power=line`. On an overhead line such a vertex is usually a tower or pole, but
the source extract does not carry the node's own tags, so a point here is not a
surveyed or tagged tower. Nothing is added between points, and no point is
inferred or moved.

    python3 tools/release-data/line-tags/points.py --v7-repo <clone> --out data/line-points/<stamp>
    python3 tools/release-data/line-tags/points.py --v7-repo <clone> --check data/line-points/202612061900
    GLOBALGRID2050_REPO=<clone> python3 -m unittest -v tools/release-data/line-tags/test_points.py
