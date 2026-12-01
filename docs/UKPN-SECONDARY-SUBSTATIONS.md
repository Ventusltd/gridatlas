# UKPN secondary substations — V9.198 candidate

Authoritative source: UK Power Networks Secondary Site Transformers, updated 27 November 2025, CC BY 4.0. [Source](https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-secondary-site-transformers/). Original archive pinned in data-grid-gb at 2502549fed826106c70865047a540a170dd68919; SHA256 c75933d86f4872a5f54712c0a945c283bb9038323a2ae9567df51ba3ce1b75c5.

[Permanent data manifest](https://github.com/Ventusltd/data-grid-gb/blob/1fd3185a258f528768ca9137b721e6ec65ea3551/ukpn-secondary/202612010912/manifest.json). 74,719 source records, 74,712 distinct transformer identities, 56,309 sites, 54,558 mapped sites, 1,751 sites without coordinates retained. Seven differing duplicate identity groups preserved; no inferred coordinates or capacity.

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| Map Parquet | 870439 | 32cb071845049e6955421baa31d59799f5e4c8a24d07271cca01f3833f644991 |
| Transformer Parquet | 3930813 | 3c55aeebd0a92cee6fc53d4a13a99de3faf431565832c4dce1e513599fcf0c7e |
| Canonical sites Parquet | 770997 | 725fb0c1ab078360b1b09326ab0d91bc00d7f03e4bec8c2a467debc537f7978e |

Native ukConfig extension; original MapLibre source, SCADA and fullscreen controls. No acquisition below zoom 14; details on selection at zoom 16+. Map and detail files size/hash verified before registering in existing shared DuckDB. No source ZIP network request in current runtime. Full transformer partition is downloaded on first detailed selection, then interrogated by exact site FLOC; this is not geographically selective network acquisition. Source ZIP remains independent compiler oracle. Historical 15,126-row OSM partition quarantined, not authoritative UKPN. Installed ratings are not available capacity.

Exact candidate 12a8e59478bf8e6e4aaf16c84730fc081d4d048e: [hosted validation](https://github.com/Ventusltd/gridatlas/actions/runs/46636042363) passed Chromium/WebKit both orientations, 27/27 cartridge checks, 7/7 preservation, 304 pins across 63 generations, reproducibility and size guard. Physical iPhone acceptance outstanding. Other branch-specific browser jobs skipped, not claimed as passes.

| Browser | ZIP hydration ms | Parquet hydration ms |
|---|---:|---:|
| Chromium portrait | 5050 | 6718 |
| Chromium landscape | 4930 | 6972 |
| WebKit portrait | 4807 | 6186 |
| WebKit landscape | 4670 | 6052 |

Different CI runs; comparison not controlled. Parquet load path includes shared runtime readiness, fetch/hash, DuckDB scan, Arrow-to-JS conversion, JSON parse, response serialization and native source hydration. V8 used heap after cycles 208.6–228.5 MB (excludes complete GPU/workers/WASM/OS); no equivalent ZIP baseline. Smaller compressed bytes do not establish lower memory use. Benchmark harness added to compare exact predecessor cf8ca53fd2550965f7bd742d4d62302a8b984c8e and candidate on the same runner/browser, two viewport sizes, cold contexts and same-context reloads. Reload is cache eligible, not guaranteed cache hit. Actual comparison pending; no performance threshold invented. No production merge until outstanding acceptance and regression review. See Neural Link #110.

Predecessor production V9.197, generation 202611222343, revision 745196e9ba29fd7e81161e6fa8e95ee16cd070ee. Keep immutable predecessor manifest, shell and cartridge bytes; rollback is the existing atomic composition promotion to predecessor with matching generated STATE.md.
