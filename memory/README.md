# GridAtlas browser memory — procedural large layers

CC-001 / Course of Time · 7 December 2026

**Principle:** acquire nationally, store centrally, stream locally, compute procedurally. A national database of roads, footpaths, substations, terrain or other infrastructure must not imply national browser memory residency.

## Starter module

[gridatlas-browser-memory.mjs](./gridatlas-browser-memory.mjs) is a candidate demand planner over existing VEDIC `tileCover`, `tileIdentity` and `createShardSession`. It is not installed in the live composition. No replacement map, navigation engine or DuckDB instance.

- Keep an authenticated immutable geographic catalogue; use 2,048 m physical tiles (EPSG:27700 for UK roads; other products must explicitly declare compatible CRS and pitch).
- For local navigation, request a true 10 km radius, not a 10 × 10 km square. For an active journey, prioritise the bounded upcoming route corridor and its junctions.
- Map-only viewing should request visible-area data at suitable zoom, using the existing layer delivery path. Future viewport policy must be separate from navigation demand.
- Default candidate raw transfer/residency budget: 24 MiB, 16 admitted entries, two concurrent transfers. These are provisional workload limits inherited from prior SatNav constraints, not measured browser capacity. The catalogue can cover more tiles than are admitted. Missing and deferred tiles are explicit; never report a complete graph if required data is absent.
- Use original OSM node identity for topology. No inferred connections across bridges or tunnels. Long routes require hierarchical or progressive routing, with adequate alternatives and seam continuity; never assume a narrow corridor proves a globally shortest route.
- Keep the current route as a compact separately budgeted representation. Load upcoming graph partitions; cancel stale transfers and release unneeded references under pressure using VEDIC. Cache identities include dataset, revision, CRS, representation, pitch and tile coordinates.
- Share one session among views of the same road data. Use the existing GridAtlas DuckDB-WASM broker (`window.__GRIDATLAS_DUCKDB_RUNTIME__`) for analytical/Parquet work; no duplicate WASM heap. Browser-native drawing delivery remains distinct per AGENTS.md.
- Use the existing MapLibre instance, menu inventory, satellite canvas and GPS watch. Do not intercept or disable existing controls.
- Keep data acquisition outside the user's movement loop; use published immutable shards, not thousands of public Overpass queries from mobile devices.

## Scope and limitations

The initial planner orders candidates, deduplicates overlapping local and corridor demands and admits only entries within declared raw reservations. The existing shard session verifies HTTPS delivery, exact bytes and SHA-256 and bounds transfer concurrency. It may retain undesired cached bytes until pressure requires eviction. Identical demand is not resubmitted automatically after a failure; explicit retry policy is future work. Use an authenticated catalogue, bounded upcoming route and projected metre coordinates. This module does not decode Parquet, register layers, execute routing, measure total browser memory or establish national coverage.

Raw buffer estimates (3 × source bytes + 65,536 bytes) are **not** total process memory. Before enabling a live cartridge, measure decoded Arrow/JSON, WASM memory, graph/route objects, MapLibre worker and GPU allocations, network buffers and simultaneous workloads. Establish a page-wide aggregate admission budget rather than multiplying a per-session allowance. Close query connections and release temporary tables, buffers, object URLs and sources when no longer needed. No promise of immediate garbage collection.

Required verification before integration: repeated pans and journeys, cross-tile and revision changes, missing/oversized shards, cancelled and delayed requests, cache reuse, peak resource measurements, both Chromium and WebKit mobile browsers, and preserved menu controls. Long journeys must not be limited to the active radius. Keep all accepted production tests unchanged.

## Existing foundations

- [VEDIC core](../tools/vedic/regional-core.mjs)
- [VEDIC transport](../tools/vedic/regional-io.mjs)
- [Shared DuckDB browser bridge](../atlas/cartridges/202609241251-streaming-parquet-bridge-v9-5.js)
- [Data Grid GB DuckDB/Parquet methods](https://github.com/Ventusltd/data-grid-gb/blob/ad88ffbb3711a3c80261074311c3fc92b4430a9d/repd_columnar/export.py)
- [Road layer catalogue](https://github.com/Ventusltd/roads-local/blob/3c91de08d834364bb7abdcee78587f0a051cab2e/columnar/layers.json)
- [National road references](https://github.com/Ventusltd/roads-national/blob/946820056b9ebddab80e8515d7f911335e3dde90/manifest.json)

The same policy is intended for roads, walking paths, high-density electricity networks, LiDAR/terrain, buildings and similar large geographical layers, subject to appropriate per-product resolution, data licensing, memory measurement and transport adapters.

Production composition and immutable shells remain untouched.

## A04 shared raw admission candidate

Use one `createPageMemory()` per application page, injected into consumers. Each consumer calls `updateDemand(id, input, priority)`, `status(id)`, `borrow(id,key,fn)` and `removeDemand(id)`. Higher integer priority wins; ties use consumer ID. The inherited transport is shared, including its transfer reservations and bounded cache. Consumers requesting the same immutable identity share one payload. Conflicting digests or lengths for an admitted candidate identity are rejected. `status` distinguishes pending, failed, ready, deferred and missing; ready means hash-verified raw bytes only. Explicit `retry()` retries failed transfers. Call `close()` at terminal page disposal.

This is a candidate raw-data coordinator, not an installed cartridge. Each consumer initially uses the existing local demand planner before global arbitration; this is not a globally optimal scheduler. Catalogue paging, authenticated empty-coverage receipts, viewport-specific demand, per-dataset projection/pitch, decoded/GPU/route memory accounting and browser measurements remain outstanding. Missing/deferred geography is currently expressed as tile coordinates for individual planning and immutable identity for aggregate deferral; consumers must not infer graph completeness from either. No real-road or mobile-browser result is implied by controlled tests.

## A04 turn 02: canonical receipts and estimated auxiliary reservations

`createPageMemory.status(id)` now returns canonical VEDIC identity strings for all states, including `empty`. Legacy `planDemand.missing/deferred` remain coordinate strings; its new `missingKeys/deferredKeys` are canonical. `adaptPublicationReceipt(receipt,{url,verifyEmpty})` maps the A03 publication gate's GB schema; caller must authenticate the manifest and independently confirm delivery URL or empty-coverage evidence. No arbitrary receipt status establishes public access. A05 may map an empty key to a verified empty source only after that upstream evidence. Ready remains raw-byte verification, not decoded graph readiness. Northern Ireland remains blocked pending an agreed projection.

`createPageMemory({auxiliaryMaxBytes})` adds a separate explicitly estimated auxiliary ledger, disabled by default (zero). `reserveAuxiliary(id,{bytes,kind})` returns a release-once lease or null under pressure. Hold reservations through the actual lifetime of private copies, decoder buffers, graph and retained route allocations; do not release on demand removal or close before actual ownership ends. `snapshot()` reports current and peak auxiliary reservations, not process memory. The raw cap and auxiliary cap are separate; integrators must choose both together with measured mobile evidence. No actual DuckDB allocation or heap/GPU measurement is implemented here.
