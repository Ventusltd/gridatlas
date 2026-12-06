#!/usr/bin/env python3
"""Tests for the line-tags side files. Standard library only, no network.

    python3 -m unittest -v tools/release-data/line-tags/test_build.py

The rebuild test needs a clone of Ventusltd/globalgrid2050 holding the pinned commit:
set GLOBALGRID2050_REPO=<path>; without it that one test is skipped and says so.
"""

import hashlib
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HERE)
import build  # noqa: E402

RELEASE = os.path.join(ROOT, "data", "line-tags", "202612061840")
CABLES = {66: 414, 132: 1445, 220: 74, 275: 365, 400: 415}


def feature(power=None, voltage="132000", name=None, coords=((0.0, 51.0), (0.01, 51.01)), **tags):
    props = {"voltage": voltage}
    if power is not None:
        props["power"] = power
    if name is not None:
        props["name"] = name
    props.update(tags)
    return {"type": "Feature", "properties": props,
            "geometry": {"type": "LineString", "coordinates": [list(c) for c in coords]}}


def stripped(f):
    """The v9 form of a v7 feature: tags other than voltage and name removed."""
    g = json.loads(json.dumps(f))
    g["properties"] = {k: v for k, v in g["properties"].items() if k in ("voltage", "name")}
    return g


class Release(unittest.TestCase):
    """The committed release, checked against the repository's own line files."""

    @classmethod
    def setUpClass(cls):
        with open(os.path.join(RELEASE, "manifest.json"), encoding="utf-8") as f:
            cls.manifest = json.load(f)
        cls.docs = {}
        for kv, _, _, _ in build.FILES:
            with open(os.path.join(RELEASE, f"grid_{kv}kv.tags.json"), encoding="utf-8") as f:
                cls.docs[kv] = json.load(f)

    def test_manifest_lists_every_file_with_its_hash(self):
        names = sorted(os.listdir(RELEASE))
        self.assertEqual(names, sorted([e["path"] for e in self.manifest["files"]] + ["manifest.json"]))
        for e in self.manifest["files"]:
            with open(os.path.join(RELEASE, e["path"]), "rb") as f:
                data = f.read()
            self.assertEqual(len(data), e["bytes"], e["path"])
            self.assertEqual(hashlib.sha256(data).hexdigest(), e["sha256"], e["path"])

    def test_licence_and_status_travel_with_every_file(self):
        for doc in list(self.docs.values()) + [self.manifest]:
            self.assertEqual(doc["licence"], "ODbL 1.0")
            self.assertIn("OpenStreetMap contributors", doc["attribution"])
            self.assertEqual(doc["status"], "public data snapshot, not live")

    def test_applies_to_the_line_file_in_this_repository(self):
        for kv, doc in self.docs.items():
            with open(os.path.join(ROOT, doc["applies_to"]["path"]), "rb") as f:
                data = f.read()
            self.assertEqual(hashlib.sha256(data).hexdigest(), doc["applies_to"]["sha256"])
            self.assertEqual(len(json.loads(data)["features"]), doc["applies_to"]["features"])

    def test_one_row_per_feature_in_order(self):
        for kv, doc in self.docs.items():
            self.assertEqual(doc["fields"], build.FIELDS)
            self.assertEqual([r[0] for r in doc["rows"]], list(range(doc["applies_to"]["features"])))

    def test_every_value_is_a_mapped_string_or_unknown(self):
        for kv, doc in self.docs.items():
            for r in doc["rows"]:
                self.assertEqual(len(r), len(build.FIELDS))
                for v in r[1:]:
                    self.assertIsInstance(v, str)
                    self.assertNotEqual(v, "")

    def test_placement_is_the_power_tag_and_nothing_else(self):
        p, pl = build.FIELDS.index("power"), build.FIELDS.index("placement")
        for kv, doc in self.docs.items():
            for r in doc["rows"]:
                self.assertIn(r[pl], ("overhead", "cable", "unknown"))
                self.assertEqual(r[pl], {"line": "overhead", "cable": "cable"}.get(r[p], "unknown"))

    def test_cable_counts(self):
        for kv, n in CABLES.items():
            self.assertEqual(self.docs[kv]["counts"]["placement"].get("cable"), n, f"{kv} kV")

    def test_osm_ids_are_unknown_in_this_release(self):
        # The v7 extract kept no element ids; none may be invented.
        for doc in self.docs.values():
            self.assertEqual({r[1] for r in doc["rows"]}, {"unknown"})

    def test_disagreements_are_listed_not_resolved(self):
        total = sum(len(d["disagreements"]["rows"]) for d in self.docs.values())
        self.assertEqual(total, 79)  # 16 power=line under ground, 63 power=cable above
        for doc in self.docs.values():
            for row, power, location in doc["disagreements"]["rows"]:
                r = doc["rows"][row]
                self.assertEqual((r[2], r[3]), (power, location))
                self.assertEqual(r[-1], {"line": "overhead", "cable": "cable"}[power])

    def test_rebuild_equals_release(self):
        repo = os.environ.get("GLOBALGRID2050_REPO")
        if not repo:
            self.skipTest("GLOBALGRID2050_REPO not set: rebuild not run")
        self.assertEqual(build.main(["--v7-repo", repo, "--root", ROOT, "--check", RELEASE]), 0)


class Join(unittest.TestCase):
    """The join rules on small fixtures."""

    def test_absent_tag_is_unknown_never_a_default(self):
        v7 = [feature(power="line")]
        rows, _, _ = build.join(132, v7, [stripped(f) for f in v7], None)
        r = dict(zip(build.FIELDS, rows[0]))
        for t in ("location", "tunnel", "layer", "cables", "circuits", "ref"):
            self.assertEqual(r[t], "unknown")
        self.assertEqual(r["osm_id"], "unknown")

    def test_no_power_tag_gives_unknown_whatever_the_voltage(self):
        v7 = [feature(power=None, voltage="400000", operator="National Grid")]
        rows, _, _ = build.join(400, v7, [stripped(f) for f in v7], None)
        self.assertEqual(rows[0][-1], "unknown")

    def test_location_does_not_change_placement(self):
        v7 = [feature(power="line", location="underground"), feature(power="cable", location="overground")]
        rows, dis, _ = build.join(132, v7, [stripped(f) for f in v7], None)
        self.assertEqual([r[-1] for r in rows], ["overhead", "cable"])
        self.assertEqual(dis, [[0, "line", "underground"], [1, "cable", "overground"]])

    def test_mismatch_stops_the_build(self):
        v7 = [feature(power="line", name="A")]
        v9 = [stripped(feature(power="line", name="B"))]
        with self.assertRaises(build.Stop):
            build.join(132, v7, v9, None)
        with self.assertRaises(build.Stop):
            build.join(132, v7, [], None)
        moved = stripped(feature(power="line", name="A", coords=((0.0, 51.0), (0.02, 51.01))))
        with self.assertRaises(build.Stop):
            build.join(132, v7, [moved], None)

    def test_osm_id_only_on_one_exact_match(self):
        a = feature(power="line", coords=((0.0, 51.0), (0.01, 51.01)))
        b = feature(power="cable", coords=((1.0, 52.0), (1.01, 52.01)))
        c = feature(power="line", coords=((2.0, 53.0), (2.01, 53.01)))
        v7 = [a, b, c]
        index = {
            ("line", "132000", build.coord_key(a["geometry"]["coordinates"])): [11],
            ("cable", "132000", build.coord_key(b["geometry"]["coordinates"])): [12, 13],  # two ways: held
        }
        rows, _, ids = build.join(132, v7, [stripped(f) for f in v7], index)
        self.assertEqual([r[1] for r in rows], ["way/11", "unknown", "unknown"])
        self.assertEqual(ids, {"matched": 1, "unknown": 2})

    def test_osm_ids_read_from_overpass_json(self):
        with tempfile.TemporaryDirectory() as d:
            doc = {"elements": [{"type": "way", "id": 99, "tags": {"power": "line", "voltage": "132000"},
                                 "geometry": [{"lat": 51.0, "lon": 0.0}, {"lat": 51.01, "lon": 0.01}]}]}
            with open(os.path.join(d, "grid_132kv.overpass.json"), "w") as f:
                json.dump(doc, f)
            index = build.load_osm_ids(d, 132)
            v7 = [feature(power="line")]
            rows, _, _ = build.join(132, v7, [stripped(f) for f in v7], index)
            self.assertEqual(rows[0][1], "way/99")
            self.assertIsNone(build.load_osm_ids(d, 66))

    def test_out_refuses_to_rewrite_a_release(self):
        with tempfile.TemporaryDirectory() as d:
            target = os.path.join(d, "202612061840")
            os.makedirs(target)
            open(os.path.join(target, "x"), "w").close()
            repo = os.environ.get("GLOBALGRID2050_REPO", d)
            self.assertNotEqual(build.main(["--v7-repo", repo, "--root", ROOT, "--out", target]), 0)


if __name__ == "__main__":
    unittest.main()
