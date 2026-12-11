"""Offline unit tests for acceptance fixture policy; no browser success claim."""
import copy
import unittest
from native_browser import validate_fixture, check_site, remaining, route_length

BASE = {
    "schema":"cc001.native-browser-fixture.v1", "commit":"a"*40,
    "manifest_sha256":"b"*64, "composition_sha256":"c"*64,
    "manifest_url":"https://example.invalid/immutable/manifest.json",
    "partitions":[{"url":"https://example.invalid/immutable/tile.parquet",
                   "sha256":"d"*64,"bytes":184433,"rows":7268}],
    "coverage":"complete", "coverage_evidence":"https://example.invalid/evidence",
    "origin":[-0.32,51.51],"target":[-0.319,51.511],
    "expected_route_m":160,
    "observations":[
        {"at":[-0.32,51.5101],"wait_ms":1000,"accuracy_m":4,"instruction":"left"},
        {"at":[-0.3199,51.5103],"wait_ms":1000,"accuracy_m":4},
        {"at":[-0.3195,51.5105],"wait_ms":1000,"accuracy_m":4,"instruction":"right"},
        *[{"at":[-0.319,51.511],"wait_ms":1000,"accuracy_m":4} for _ in range(3)]
    ]
}
class FixtureGate(unittest.TestCase):
    def test_navigation(self):
        self.assertIs(validate_fixture(BASE), BASE)
    def test_partial(self):
        f=copy.deepcopy(BASE);f["coverage"]="partial"
        with self.assertRaisesRegex(ValueError,"coverage"):validate_fixture(f)
        self.assertIs(validate_fixture(f,diagnostic=True),f)
    def test_diagnostic_not_complete(self):
        with self.assertRaises(ValueError):validate_fixture(BASE,diagnostic=True)
    def test_missing_pin(self):
        f=copy.deepcopy(BASE);f.pop("composition_sha256")
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_bad_manifest(self):
        f=copy.deepcopy(BASE);f["manifest_url"]="http://example.invalid/a"
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_duplicate_partition(self):
        f=copy.deepcopy(BASE);f["partitions"].append(f["partitions"][0])
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_oversize_partition(self):
        f=copy.deepcopy(BASE);f["partitions"][0]["bytes"]=8*1024*1024+1
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_missing_turn(self):
        f=copy.deepcopy(BASE);del f["observations"][2]["instruction"]
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_arrival_requires_three_fixes(self):
        f=copy.deepcopy(BASE);f["observations"][-3]["at"]=f["origin"]
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_stale_cadence(self):
        f=copy.deepcopy(BASE);f["observations"][-1]["wait_ms"]=3000
        with self.assertRaises(ValueError):validate_fixture(f)
    def test_native_url(self):
        check_site("https://example.invalid/atlas/v/candidate/",BASE["commit"])
        check_site("http://127.0.0.1:8873/atlas/v/candidate/",BASE["commit"])
        for u in ("https://example.invalid/atlas/","https://example.invalid/atlas/v/latest/",
                  "http://example.invalid/atlas/v/candidate/"):
            with self.assertRaises(ValueError):check_site(u,BASE["commit"])
    def test_distance_display(self):
        self.assertEqual(remaining("Turn left · 1.20 km remaining"),1200)
        self.assertEqual(remaining("50 m remaining · Turn right"),50)
        with self.assertRaises(ValueError):remaining("Route unavailable")
    def test_route_geometry(self):
        self.assertGreater(route_length([BASE["origin"],BASE["target"]]),100)
        with self.assertRaises(ValueError):route_length([[0,91],[1,2]])

if __name__=="__main__":
    unittest.main()
