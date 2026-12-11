# CC-001 Python CI native browser acceptance

Coordinator lane; A06 owns application assembly. These scripts add no runtime, map,
GPS watch, provider, routing algorithm, workflow file or production change.

## Commands

```sh
python3 -m unittest discover -s tools/cc001-guidance -p 'test_*.py' -v
python3 -m py_compile tools/cc001-guidance/native_browser.py
# A06 supplies exact preview URL and authenticated fixture after composition.
python3 tools/cc001-guidance/native_browser.py --site "$CANDIDATE_URL" \
  --fixture "$FIXTURE" --fixture-sha256 "$FIXTURE_SHA256" \
  --out "$RUNNER_TEMP/cc001-browser" --browser chromium
```

Repeat on WebKit and both mobile orientations (both are exercised by the script).
Use the existing nine-workflow inventory and the existing repository Playwright
installation patterns. Use the Playwright version independently verified for
the candidate, not an older WebKit merely for convenience. Preserve reports,
screenshots and failures in CI. Do not upload private coordinates.

## Fixture contract (proposed, awaiting A06/A05 agreement)

A JSON file with schema cc001.native-browser-fixture.v1, exact 40-character
candidate commit, SHA256 of the served pinned composition current.json, exact
manifest_url and manifest_sha256, partitions [{url,sha256,bytes,rows}],
coverage "complete" or "partial", coverage_evidence (independently verified
receipt), origin/target [longitude,latitude]. For navigation: expected_route_m
from independent graph test, observations [{at,wait_ms,accuracy_m,instruction?,
remaining_max_m?}] with independently selected left and right turns, real
walking cadence, and three final distinct observations at destination.
Fixture bytes pinned separately by CI. Synthetic unit-test fixture is not a
real route and must never be used as actual browser acceptance.

A06 should emit a read-only window.__GRIDATLAS_CC001_DIAGNOSTIC__ receipt only
after actual shared WASM readback: schema cc001.native-road-readback.v1,
status "complete", manifest_sha256, coverage, navigation_eligible boolean,
partitions [{sha256,bytes,rows,verified_buffer:true}]. "complete" here means
the readback operation completed, NOT geographically complete coverage.
Do not fabricate this telemetry in the harness. A04 resource trace is separate.
The test checks observed network response bytes and this receipt, then the
existing native map, guidance DOM and one GPS boundary. It does not prove
absolute process memory or all possible map/worker allocations.

## Actual source available for diagnostic (not route acceptance)

A03 data commit 9b7ff47edac01754612df6c7ccabd054108cf926.
Manifest SHA f17e5e5a72373f84859d5d174923608a5e03ffbb6f767df8bd1fe2f9fb14b07a.
Parquet SHA e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89,
184433 bytes, 7268 rows. Both URLs at
https://github.com/Ventusltd/roads-local/tree/9b7ff47edac01754612df6c7ccabd054108cf926/published/cc001-a03/252-88/e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89
A03 GET/CORS success: https://github.com/Ventusltd/roads-local/actions/runs/47938749396/job/147046309817
A01 lineage success: https://github.com/Ventusltd/roads-local/actions/runs/47938821195/job/147046563834

Use --diagnostic with an explicit partial coverage fixture and verified source
manifest. The sample must be actually loaded and decoded through the shared
runtime, while native navigation must remain unavailable. The navigation gate
requires separate independently complete coverage and a real route fixture.
The browser receipt checks the existing satnav-active-walking-route layer,
existing guidance DOM, route distance oracle, both turns, no premature
arrival, advancing distance, and one GPS watch cleared on stop. Existing
MapLibre and DuckDB object identity and native menu button count are checked;
this is not a substitute for the full inherited menu and runtime regression.

Neither script builds a live candidate by itself. Local environment cannot
resolve github.com and has no installed Playwright browser binaries. Hosted
browser execution requires A06 composition and route fixture, actual telemetry,
and CI installation. No navigation success claimed by this branch.
