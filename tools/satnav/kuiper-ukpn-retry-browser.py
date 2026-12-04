"""Run the inherited PR158 failure/continuity browser suite, then enforce the retry budget.
Requires the integrated successor composition and PR158 script. Simulated sensors only.
ORIENT_GENERATION must be supplied explicitly by the integrator.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

assert os.environ.get("ORIENT_GENERATION"), "Specify the integrated candidate generation"
test = Path(__file__).with_name("kuiper-v9221-layer-failure-browser.py")
run = subprocess.run([sys.executable, str(test)], capture_output=True, text=True)
print(run.stdout, end="", flush=True)
print(run.stderr, end="", file=sys.stderr, flush=True)
assert run.returncode == 0, f"Inherited continuity suite failed: {run.returncode}"
receipt = json.loads(run.stdout.strip().splitlines()[-1])
assert receipt["result"] == "pass", receipt
# The inherited observation window starts AFTER the first confirmed abort.
# Allow at most five additional downloads in its 30-second continuous-failure window.
counts = receipt["ukpn_failed_retry_30s"]
assert counts["mapRequests_delta"] <= 5, counts
assert counts["aborted_delta"] <= 5, counts
assert receipt["final"]["tracking"] and receipt["final"]["arrowVisible"], receipt
assert receipt["final"]["gps"] == {"starts": [1], "stops": []}, receipt
assert receipt["scenarios"]["C_ukpn_recovery"]["viewportQueries"] > 0, receipt
print(json.dumps({"result": "pass", "browser": receipt["browser"], "generation": receipt["generation"], "retry_window": counts, "physical_device": False}), flush=True)
