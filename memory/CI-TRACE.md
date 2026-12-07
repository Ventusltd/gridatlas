# A04 CI resource trace

Run python3 -m unittest discover -s memory -p test_ci_memory_gate.py -v
and python3 memory/ci_memory_gate.py --output /tmp/cc001-memory-trace.json.
The producer exercises the actual shared memory authority with a controlled
184433-byte synthetic payload, forced late cancellation, shared downloads,
private-copy lease lifetime and teardown. The independent Python checker
rejects counter, coverage and lifecycle contradictions. Observations are
sampled raw counters and auxiliary estimates, not browser process memory.

After A03 provides the verified immutable public raw HTTPS object, run:
python3 memory/ci_memory_gate.py --sample-url "$A03_IMMUTABLE_URL" --output /tmp/cc001-live-memory.json

Live mode pins the actual A03 candidate size and SHA256 and uses the actual
Node fetch plus inherited verified transport. It does not test browser CORS,
DuckDB decode, native controls or navigation; the source remains partial.
A06 owns those checks and may produce analogous resource traces around the
real WASM lifecycle. The v1 checker is specific to the A04 scenario and does
not certify arbitrary browser traces. No workflow, data or app deployment
is triggered by this script. Existing nine-workflow guard remains intact.

## Pinned actual source
A03 data commit: 9b7ff47edac01754612df6c7ccabd054108cf926.
URL: https://raw.githubusercontent.com/Ventusltd/roads-local/9b7ff47edac01754612df6c7ccabd054108cf926/published/cc001-a03/252-88/e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89/local-252-88.parquet
Revision: 2026-12-07T22:41:09Z-ef374fb93c3a47023bbe377fe4e365fd9e1e549a6812ee3d57b02843407ad3a4
Representation: complete-original-ways.v1. This partial source is not navigation eligible.
The first strict trace discovered a terminal metadata mismatch; inherited pool
now disposes resident metadata after cancellation settles. The checker retains
its original terminal zero requirements. CI executes controlled and live modes.
