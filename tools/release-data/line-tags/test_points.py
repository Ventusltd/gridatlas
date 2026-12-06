#!/usr/bin/env python3
"""Tests for the line-points side files. Standard library only, no network.

    python3 -m unittest -v tools/release-data/line-tags/test_points.py

Set GLOBALGRID2050_REPO=<clone of Ventusltd/globalgrid2050> to also rebuild the
release and compare every decoded point with the source; without it those two
tests are skipped and say so.
"""

import hashlib
import json
import os
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HERE)
import build  # noqa: E402
import points  # noqa: E402

RELEASE = os.path.join(ROOT, "data", "line-points", "202612061900")
TAGS = os.path.join(ROOT, "data", "line-tags", "202612061840")
KVS = [kv for kv, _, _, _ in build.FILES]


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


class Release(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        cls.manifest = load(os.path.join(RELEASE, "manifest.json"))
        cls.docs = {kv: load(os.path.join(RELEASE, f"grid_{kv}kv.points.json")) for kv in KVS}
        cls.tags = {kv: load(os.path.join(TAGS, f"grid_{kv}kv.tags.json")) for kv in KVS}

    def test_manifest_lists_every_file_with_its_hash(self):
        self.assertEqual(sorted(os.listdir(RELEASE)),
                         sorted([e["path"] for e in self.manifest["files"]] + ["manifest.json"]))
        for e in self.manifest["files"]:
            with open(os.path.join(RELEASE, e["path"]), "rb") as f:
                data = f.read()
            self.assertEqual((len(data), hashlib.sha256(data).hexdigest()), (e["bytes"], e["sha256"]))

    def test_licence_status_and_what_a_point_is_travel_with_every_file(self):
        for doc in list(self.docs.values()) + [self.manifest]:
            self.assertEqual(doc["licence"], "ODbL 1.0")
            self.assertIn("OpenStreetMap contributors", doc["attribution"])
            self.assertEqual(doc["status"], "public data snapshot, not live")
            self.assertIn("not a surveyed or tagged tower", doc["what_a_point_is"])

    def test_rows_are_exactly_the_overhead_rows_of_the_tags_release(self):
        for kv in KVS:
            want = [r[0] for r in self.tags[kv]["rows"] if r[-1] == "overhead"]
            self.assertEqual([r[0] for r in self.docs[kv]["rows"]], want, f"{kv} kV")
            self.assertEqual(self.docs[kv]["applies_to"], self.tags[kv]["applies_to"])

    def test_points_decode_inside_great_britain_and_match_the_counts(self):
        for kv, doc in self.docs.items():
            n = 0
            for r in doc["rows"]:
                if r[1] == build.UNKNOWN:
                    self.assertEqual(len(r), 2)
                    continue
                self.assertTrue(all(isinstance(v, int) for v in r[1:]))
                self.assertEqual(len(r) % 2, 1)
                pts = points.decode(r[1:])
                self.assertGreaterEqual(len(pts), 2)
                for x, y in pts:
                    self.assertTrue(-9.0 < x < 2.5 and 49.0 < y < 61.5, (kv, r[0], x, y))
                n += len(pts)
            self.assertEqual(n, doc["counts"]["points"])

    def test_points_equal_the_source_exactly(self):
        repo = os.environ.get("GLOBALGRID2050_REPO")
        if not repo:
            self.skipTest("GLOBALGRID2050_REPO not set: source comparison not run")
        for kv, _, v7_blob, _ in build.FILES:
            _, data = build.read_v7(repo, kv, v7_blob)
            feats = json.loads(data)["features"]
            for r in self.docs[kv]["rows"]:
                self.assertEqual(points.decode(r[1:]), feats[r[0]]["geometry"]["coordinates"], (kv, r[0]))

    def test_rebuild_equals_release(self):
        repo = os.environ.get("GLOBALGRID2050_REPO")
        if not repo:
            self.skipTest("GLOBALGRID2050_REPO not set: rebuild not run")
        self.assertEqual(points.main(["--v7-repo", repo, "--root", ROOT, "--check", RELEASE]), 0)


class Encoding(unittest.TestCase):

    def test_round_trip_is_exact(self):
        c = [[-3.502568, 52.3014498], [-3.5017674, 52.300977], [0.0000001, -0.0000001]]
        self.assertEqual(points.decode(points.encode(c)), c)

    def test_first_pair_absolute_then_deltas(self):
        self.assertEqual(points.encode([[1.0, 2.0], [1.0000001, 1.9999999]]),
                         [10000000, 20000000, 1, -1])

    def test_unknown_geometry_and_cables(self):
        def f(power, coords, gtype="LineString"):
            return {"type": "Feature", "properties": {"power": power, "voltage": "132000"},
                    "geometry": {"type": gtype, "coordinates": coords}}
        line = [[0.0, 51.0], [0.001, 51.001]]
        v7 = [f("line", line), f("cable", line), f("line", [[0.0, 51.0], [0.0, 51.0]])]
        v7[2]["geometry"]["coordinates"] = [[0.0, 51.0]]  # one point: no usable line
        saved = (build.FILES, build.read_v7, build.read_v9, build.join)
        try:
            body = json.dumps({"features": v7}).encode()
            build.FILES = [(132, "x", "y", 3)]
            build.read_v7 = lambda repo, kv, blob: ("v7.geojson", body)
            build.read_v9 = lambda root, kv, blob: ("v9.geojson", body)
            build.join = lambda kv, a, b, idx: (
                [[i, "unknown", ft["properties"]["power"]] + ["unknown"] * 6 +
                 [{"line": "overhead", "cable": "cable"}[ft["properties"]["power"]]] for i, ft in enumerate(a)],
                [], {})
            files = points.build_points(ROOT, "-", "202612061900")
        finally:
            build.FILES, build.read_v7, build.read_v9, build.join = saved
        doc = json.loads(files["grid_132kv.points.json"])
        self.assertEqual(doc["rows"], [[0] + points.encode(line), [2, "unknown"]])
        self.assertEqual(doc["counts"]["rows_unknown_geometry"], 1)
        self.assertEqual(doc["counts"]["rows_not_overhead"], 1)

    def test_finer_than_1e7_stops(self):
        with self.assertRaises(build.Stop):
            points.encode([[0.00000001, 0.0]])


if __name__ == "__main__":
    unittest.main()
