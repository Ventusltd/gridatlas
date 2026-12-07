"""Independent checker regression: mutate a real controlled JS trace."""
import copy
import json
import subprocess
import unittest
from ci_memory_gate import HERE, SAMPLE_BYTES, validate


class TraceGate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.trace = json.loads(subprocess.check_output(
            ["node", str(HERE / "ci-memory-trace.mjs")], text=True, timeout=30))

    def changed(self, stage, field, value):
        trace = copy.deepcopy(self.trace)
        next(e for e in trace["events"] if e["stage"] == stage)["snapshot"][field] = value
        return trace

    def test_real_controlled_trace(self):
        result = validate(self.trace)
        self.assertEqual(result["requests"], 3)
        self.assertEqual(result["aborts"], 1)
        self.assertEqual(result["sampledRawReservedBytes"], 3 * SAMPLE_BYTES + 65536)

    def test_premature_cancel_release(self):
        with self.assertRaisesRegex(ValueError, "stale transfer"):
            validate(self.changed("cancel-overlap", "reservedBytes", 0))

    def test_raw_budget_exceeded(self):
        with self.assertRaisesRegex(ValueError, "raw byte ceiling"):
            validate(self.changed("shared-pending", "reservedBytes", 24 * 1024 * 1024 + 1))

    def test_auxiliary_lease_disappears(self):
        with self.assertRaisesRegex(ValueError, "prematurely"):
            validate(self.changed("copy-after-remove", "auxiliaryBytes", 0))

    def test_false_navigation_claim(self):
        trace = copy.deepcopy(self.trace)
        trace["navigationAccepted"] = True
        with self.assertRaisesRegex(ValueError, "unsupported"):
            validate(trace)

    def test_missing_stage(self):
        trace = copy.deepcopy(self.trace)
        trace["events"].pop()
        with self.assertRaisesRegex(ValueError, "stages"):
            validate(trace)

    def test_owner_mismatch(self):
        with self.assertRaisesRegex(ValueError, "raw owner mismatch"):
            validate(self.changed("shared-ready", "rawOwnedBytes", 0))

    def test_terminal_leak(self):
        with self.assertRaisesRegex(ValueError, "terminal resources"):
            validate(self.changed("closed", "auxiliaryLeases", 1))


if __name__ == "__main__":
    unittest.main()
