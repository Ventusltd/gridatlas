"""A04 independent trace checker and CI entry point (standard library only).

Checks sampled raw/auxiliary accounting, not browser process memory or route
coverage. Optional live mode consumes A03's pinned partial Parquet object
through the actual JavaScript shard transport. No new publication or decoder.
"""
import argparse
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
SAMPLE_BYTES = 184433
SAMPLE_SHA = "e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89"
SAMPLE_URL = "https://raw.githubusercontent.com/Ventusltd/roads-local/9b7ff47edac01754612df6c7ccabd054108cf926/published/cc001-a03/252-88/e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89/local-252-88.parquet"
SAMPLE_REVISION = "2026-12-07T22:41:09Z-ef374fb93c3a47023bbe377fe4e365fd9e1e549a6812ee3d57b02843407ad3a4"
STATES = ("ready", "empty", "pending", "failed", "deferred", "missing")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value):
    require(type(value) is int and value >= 0, "invalid nonnegative counter")
    return value


def validate(trace):
    require(trace.get("schema") == "cc001.memory.trace.v1", "unknown trace schema")
    mode = trace.get("mode")
    require(mode in ("controlled", "live-partial"), "unknown trace mode")
    require(trace.get("navigationAccepted") is False and
            trace.get("processMemoryMeasured") is False, "unsupported product claim")
    source = trace["source"]
    require(source["bytes"] == SAMPLE_BYTES, "sample size mismatch")
    require(isinstance(source["sha256"], str) and
            re.fullmatch(r"[0-9a-f]{64}", source["sha256"]), "invalid source digest")
    if mode == "live-partial":
        require(source["sha256"] == SAMPLE_SHA, "live source digest mismatch")
        require(trace["coverage"] == "partial-source-candidate-not-complete",
                "partial coverage promoted")
        require(source["url"] == SAMPLE_URL, "unverified delivery identity")
    else:
        require(source["url"] is None and trace["coverage"] == "synthetic",
                "fixture mislabelled")
    limits = trace["limits"]
    require(limits == {"rawBytes": 24 * 1024 * 1024, "entries": 1,
                       "concurrent": 1, "auxiliaryBytes": SAMPLE_BYTES},
            "trace policy changed")
    expected = ["shared-pending"]
    if mode == "controlled":
        expected += ["cancel-overlap", "replacement-ready"]
    expected += ["shared-ready", "copy-owned", "copy-after-remove",
                 "copy-released", "closed"]
    events = trace["events"]
    require([e["stage"] for e in events] == expected, "missing or reordered stages")
    previous_requests = previous_aborts = previous_peak = 0
    peaks = {"sampledRawResidentBytes": 0, "sampledRawReservedBytes": 0,
             "sampledRawCombinedBytes": 0, "auxiliaryEstimateBytes": 0}
    by_stage = {}
    for e in events:
        by_stage[e["stage"]] = e
        s = e["snapshot"]
        requests, aborts = integer(e["requests"]), integer(e["aborts"])
        require(requests >= previous_requests and aborts >= previous_aborts and
                aborts <= requests, "nonmonotonic request accounting")
        previous_requests, previous_aborts = requests, aborts
        resident, reserved = integer(s["residentBytes"]), integer(s["reservedBytes"])
        require(integer(s["rawOwnedBytes"]) == resident, "raw owner mismatch")
        require(resident + reserved <= limits["rawBytes"], "raw byte ceiling exceeded")
        require(integer(s["resident"]) + integer(s["inflight"]) <= limits["entries"],
                "resident plus inflight entries exceed cap")
        require(s["inflight"] <= limits["concurrent"], "concurrency exceeded")
        require(integer(s["admitted"]) <= limits["entries"] and
                integer(s["admissionEstimate"]) <= limits["rawBytes"], "admission cap exceeded")
        aux, peak = integer(s["auxiliaryBytes"]), integer(s["peakAuxiliaryBytes"])
        require(s["auxiliaryMaxBytes"] == limits["auxiliaryBytes"] and
                aux <= peak <= limits["auxiliaryBytes"] and peak >= previous_peak,
                "auxiliary accounting exceeded or regressed")
        previous_peak = peak
        integer(s["auxiliaryLeases"])
        require(integer(s["consumers"]) == len(e["consumers"]), "consumer count mismatch")
        for status in e["consumers"].values():
            keys = []
            for state in STATES:
                require(isinstance(status[state], list), "invalid state list")
                for key in status[state]:
                    require(isinstance(key, str), "invalid key")
                    identity = json.loads(key)
                    require(isinstance(identity, list) and len(identity) == 10 and
                            identity[0] == "vedic.tile.v1" and
                            identity[1:8] == ["roads-local", SAMPLE_REVISION,
                                              "EPSG:27700", "complete-original-ways.v1", 2048, 0, 0] and
                            all(type(x) is int for x in identity[8:]), "noncanonical identity")
                    keys.append(key)
            require(len(keys) == len(set(keys)), "overlapping states")
            require(status["complete"] is (not any(status[k] for k in STATES[2:])),
                    "false raw completeness")
        peaks["sampledRawResidentBytes"] = max(peaks["sampledRawResidentBytes"], resident)
        peaks["sampledRawReservedBytes"] = max(peaks["sampledRawReservedBytes"], reserved)
        peaks["sampledRawCombinedBytes"] = max(peaks["sampledRawCombinedBytes"], resident + reserved)
        peaks["auxiliaryEstimateBytes"] = max(peaks["auxiliaryEstimateBytes"], peak)
    pending = by_stage["shared-pending"]
    require(pending["requests"] == 1 and pending["snapshot"]["inflight"] == 1 and
            pending["snapshot"]["reservedBytes"] == 3 * SAMPLE_BYTES + 65536,
            "initial shared reservation mismatch")
    if mode == "controlled":
        stale = by_stage["cancel-overlap"]
        require(stale["aborts"] == 1 and stale["requests"] == 1 and
                stale["snapshot"]["reservedBytes"] == pending["snapshot"]["reservedBytes"],
                "stale transfer reservation released too early")
        replacement = by_stage["replacement-ready"]
        require(replacement["requests"] == 2 and
                len(replacement["consumers"]["route"]["ready"]) == 1 and
                not replacement["consumers"]["display"]["ready"], "stale tile accepted")
    ready = by_stage["shared-ready"]
    require(ready["requests"] == (1 if mode == "live-partial" else 3) and
            ready["snapshot"]["rawOwnedBytes"] == SAMPLE_BYTES and
            len(ready["consumers"]["display"]["ready"]) == 1 and
            ready["consumers"]["display"]["ready"] == ready["consumers"]["paths"]["ready"],
            "shared bytes not reused")
    for stage in ("copy-owned", "copy-after-remove"):
        require(by_stage[stage]["snapshot"]["auxiliaryBytes"] == SAMPLE_BYTES and
                by_stage[stage]["snapshot"]["auxiliaryLeases"] == 1,
                "private copy reservation prematurely released")
    require(by_stage["copy-released"]["snapshot"]["auxiliaryBytes"] == 0,
            "copy reservation leaked")
    end = by_stage["closed"]["snapshot"]
    require(end["closed"] is True and all(end[k] == 0 for k in (
        "rawOwnedBytes", "residentBytes", "reservedBytes", "resident", "inflight",
        "consumers", "admitted", "auxiliaryBytes", "auxiliaryLeases")),
        "terminal resources not released")
    return {"schema": "cc001.memory.receipt.v1", "mode": mode, "coverage": trace["coverage"],
            "source": source, "stages": len(events), "requests": previous_requests,
            "aborts": previous_aborts, **peaks, "processMemoryMeasured": False,
            "navigationAccepted": False}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--sample-url", help="A03 verified commit-addressed HTTPS URL")
    parser.add_argument("--trace-file", type=Path, help="validate an existing exact v1 trace")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    require(not (args.trace_file and args.sample_url), "choose trace or live mode")
    if args.trace_file:
        trace = json.loads(args.trace_file.read_text())
    else:
        command = ["node", str(HERE / "ci-memory-trace.mjs")]
        if args.sample_url:
            command.append(args.sample_url)
        result = subprocess.run(command, capture_output=True, text=True, timeout=90)
        require(result.returncode == 0, "trace producer failed: " + result.stderr[-4000:])
        trace = json.loads(result.stdout)
    receipt = validate(trace)
    if args.output:
        args.output.write_text(json.dumps({"trace": trace, "receipt": receipt}, indent=2) + "\n")
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
