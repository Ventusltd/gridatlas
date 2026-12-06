#!/usr/bin/env python3
"""Line and cable placement tags for the atlas-v9 line files, as a side file.

The atlas-v9 line files (atlas/releases/202608300453-atlas-v9/data/grid_<kv>kv.geojson)
carry geometry, voltage, operator and name, but not the OpenStreetMap tags that say
whether a section is mapped as an overhead line or an underground cable. The GridAtlas
v7 files (Ventusltd/globalgrid2050 repd_grid_atlasv7/data) hold the same features in the
same order with every OpenStreetMap tag kept. This tool joins the two by row, stops on
any mismatch, and writes one small side file per line file, keyed by row, with no
geometry. Tags are reported exactly as mapped; an absent tag is the string "unknown".

    python3 tools/release-data/line-tags/build.py --v7-repo <globalgrid2050 clone> --out data/line-tags/<stamp>
    python3 tools/release-data/line-tags/build.py --v7-repo <clone> --check data/line-tags/<stamp>
    ... --osm-ids <dir of Overpass JSON>   (optional; see README.md)

Python standard library only; no network. Run from the repository root.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys

SCHEMA = "gridatlas.line-tags.v1"
UNKNOWN = "unknown"
V9_RELEASE = "atlas/releases/202608300453-atlas-v9"
V7_REPO = "Ventusltd/globalgrid2050"
V7_COMMIT = "bec6cdd6af5aa0fa7a8c7abaf3a1f57dfbe851bc"
V7_DIR = "repd_grid_atlasv7/data"
# The v7 extractor: repd_grid_atlasv7/scripts/fetch_grid_datav6.py, lines 13-14,
# way["power"="line"] and way["power"="cable"] from the Overpass API, "out geom".
V7_RULE = 'repd_grid_atlasv7/scripts/fetch_grid_datav6.py:13-14 way["power"="line"] | way["power"="cable"] (Overpass, out geom)'
# Pinned inputs: (kv, v9 git blob, v7 git blob, features). A different blob stops the build.
FILES = [
    (66, "e8fec0419d5fde16fe4d88a59806607b57bfd558", "29907a71c7a3a63586725986ad4887a3a5006e83", 1171),
    (132, "5110929cb45de9e44a46d3ae4aa5bd2a4d67e111", "fe7acd7b67ecd4be9d71e4da164e496e3b08b7c0", 6227),
    (220, "6320cca1b4f448c73a3dd06094101258bb5c9042", "66d14421c7c26e18cf7fc08175dac5797b534c99", 126),
    (275, "156267fd6fb3175694de4bd74f6893fdae117294", "e1c6ee484a53affbda562cd4e19d9d9f3d8212e2", 2935),
    (400, "79a006469a93c5292dc629e5f0acdc1fd841adfa", "41f1e35147445d6a41b8dbc761e57392951d5a93", 4106),
]
# Tags copied as mapped. Voltage, operator and name are already in the v9 file and are
# not repeated (they are compared, not copied).
TAGS = ["power", "location", "tunnel", "layer", "cables", "circuits", "ref"]
FIELDS = ["row", "osm_id"] + TAGS + ["placement"]
PLACEMENT = {"line": "overhead", "cable": "cable"}
PLACEMENT_RULE = ('placement is the OpenStreetMap power tag, renamed: power=line -> "overhead", '
                  'power=cable -> "cable", anything else or no tag -> "unknown". It is never derived '
                  'from voltage, operator, location or geometry; where location disagrees with power '
                  'the row is listed under "disagreements" and both tags are given as mapped.')
# location values that disagree with the power tag (reported, never resolved).
BELOW = {"underground", "underwater", "tunnel"}
ABOVE = {"overground", "overhead", "surface", "bridge"}
END_TOLERANCE_DEG = 0.002
LICENCE = "ODbL 1.0"
ATTRIBUTION = ("Contains OpenStreetMap data (c) OpenStreetMap contributors, ODbL 1.0 "
               "(https://www.openstreetmap.org/copyright); this file is an ODbL derivative database.")
STATUS = "public data snapshot, not live"


class Stop(Exception):
    pass


def git_blob(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_v7(repo, kv, want_blob):
    path = f"{V7_DIR}/grid_{kv}kv.geojson"
    try:
        data = subprocess.check_output(["git", "-C", repo, "show", f"{V7_COMMIT}:{path}"], stderr=subprocess.PIPE)
    except subprocess.CalledProcessError as e:
        raise Stop(f"cannot read {V7_REPO}@{V7_COMMIT[:8]}:{path} from {repo}: {e.stderr.decode().strip()}")
    if git_blob(data) != want_blob:
        raise Stop(f"v7 {path}: blob {git_blob(data)} is not the pinned {want_blob}")
    return path, data


def read_v9(root, kv, want_blob):
    path = f"{V9_RELEASE}/data/grid_{kv}kv.geojson"
    with open(os.path.join(root, path), "rb") as f:
        data = f.read()
    if git_blob(data) != want_blob:
        raise Stop(f"v9 {path}: blob {git_blob(data)} is not the pinned {want_blob}")
    return path, data


def value(props, key):
    v = props.get(key)
    if v is None or v == "":
        return UNKNOWN
    return str(v)


def coord_key(coords):
    return tuple((float(x), float(y)) for x, y in coords)


def load_osm_ids(osm_dir, kv):
    """Overpass JSON (out geom, with element ids) -> {(power, voltage, coords): [way ids]}."""
    if not osm_dir:
        return None
    path = os.path.join(osm_dir, f"grid_{kv}kv.overpass.json")
    if not os.path.exists(path):
        return None
    with open(path, "rb") as f:
        doc = json.load(f)
    index = {}
    for el in doc.get("elements", []):
        if el.get("type") != "way" or "geometry" not in el or "id" not in el:
            continue
        tags = el.get("tags", {})
        key = (tags.get("power"), tags.get("voltage"), coord_key([[n["lon"], n["lat"]] for n in el["geometry"]]))
        index.setdefault(key, []).append(int(el["id"]))
    return index


def join(kv, v7_feats, v9_feats, osm_index):
    if len(v7_feats) != len(v9_feats):
        raise Stop(f"{kv} kV: v7 has {len(v7_feats)} features, v9 has {len(v9_feats)}")
    rows, disagree = [], []
    if osm_index is not None:
        # A v7 key that occurs more than once cannot name one way: held as unknown.
        v7_count = {}
        for f in v7_feats:
            p = f["properties"]
            k = (p.get("power"), p.get("voltage"), coord_key(f["geometry"]["coordinates"]))
            v7_count[k] = v7_count.get(k, 0) + 1
    ids = {"matched": 0, "unknown": 0}
    for i, (a, b) in enumerate(zip(v7_feats, v9_feats)):
        pa, pb = a["properties"], b["properties"]
        for key in ("voltage", "name"):
            if pa.get(key) != pb.get(key):
                raise Stop(f"{kv} kV row {i}: {key} differs (v7 {pa.get(key)!r}, v9 {pb.get(key)!r})")
        ga, gb = a["geometry"], b["geometry"]
        if ga["type"] != "LineString" or gb["type"] != "LineString":
            raise Stop(f"{kv} kV row {i}: geometry is not a LineString")
        ca, cb = ga["coordinates"], gb["coordinates"]
        for p, q in ((ca[0], cb[0]), (ca[-1], cb[-1])):
            if abs(p[0] - q[0]) > END_TOLERANCE_DEG or abs(p[1] - q[1]) > END_TOLERANCE_DEG:
                raise Stop(f"{kv} kV row {i}: end point moved more than {END_TOLERANCE_DEG} degrees")
        osm_id = UNKNOWN
        if osm_index is not None:
            k = (pa.get("power"), pa.get("voltage"), coord_key(ca))
            hit = osm_index.get(k, [])
            if len(hit) == 1 and v7_count[k] == 1:
                osm_id = f"way/{hit[0]}"
        ids["matched" if osm_id != UNKNOWN else "unknown"] += 1
        tags = [value(pa, t) for t in TAGS]
        power, location = tags[0], tags[1]
        placement = PLACEMENT.get(power, UNKNOWN)
        if (power == "line" and location in BELOW) or (power == "cable" and location in ABOVE):
            disagree.append([i, power, location])
        rows.append([i, osm_id] + tags + [placement])
    return rows, disagree, ids


def tally(rows):
    out = {}
    for j, name in enumerate(FIELDS):
        if name in ("row", "osm_id"):
            continue
        counts = {}
        for r in rows:
            counts[r[j]] = counts.get(r[j], 0) + 1
        out[name] = dict(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))
    return out


def dumps(obj):
    # One row per line, so a diff of two releases reads row by row.
    head = {k: v for k, v in obj.items() if k != "rows"}
    text = json.dumps(head, ensure_ascii=False, indent=1, sort_keys=False)[:-2]
    lines = ",\n".join(" " + json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in obj["rows"])
    return (text + ',\n "rows": [\n' + lines + "\n ]\n}\n").encode("utf-8")


def build(root, v7_repo, stamp, osm_dir=None):
    files, summary = {}, []
    for kv, v9_blob, v7_blob, n in FILES:
        v7_path, v7_data = read_v7(v7_repo, kv, v7_blob)
        v9_path, v9_data = read_v9(root, kv, v9_blob)
        v7_feats = json.loads(v7_data)["features"]
        v9_feats = json.loads(v9_data)["features"]
        if len(v9_feats) != n:
            raise Stop(f"{kv} kV: v9 has {len(v9_feats)} features, pinned {n}")
        rows, disagree, ids = join(kv, v7_feats, v9_feats, load_osm_ids(osm_dir, kv))
        name = f"grid_{kv}kv.tags.json"
        doc = {
            "schema": SCHEMA,
            "release": stamp,
            "status": STATUS,
            "licence": LICENCE,
            "attribution": ATTRIBUTION,
            "applies_to": {"path": v9_path, "git_blob": v9_blob, "sha256": sha256(v9_data), "features": n},
            "tags_from": {"repository": V7_REPO, "commit": V7_COMMIT, "path": v7_path, "git_blob": v7_blob,
                          "sha256": sha256(v7_data), "extract_rule": V7_RULE},
            "join": (f"row i here is feature i of applies_to (0-based). Built only when both files hold the same "
                     f"number of features, voltage and name are equal on every row and both end points agree "
                     f"within {END_TOLERANCE_DEG} degrees; any mismatch stops the build. Use a row only when the "
                     f"line file's sha256 equals applies_to.sha256."),
            "unknown": f'"{UNKNOWN}" means the source has no such tag (or, for osm_id, no element id). It is never a default.',
            "osm_id": ("OpenStreetMap element id, \"way/<n>\". The v7 extract did not keep element ids, so every row "
                       "is \"unknown\" unless the build was given Overpass JSON (--osm-ids)." if not osm_dir else
                       "OpenStreetMap element id, \"way/<n>\", where exactly one way in the given Overpass JSON has "
                       "the same power and voltage tags and the same node coordinates; otherwise \"unknown\"."),
            "placement_rule": PLACEMENT_RULE,
            "fields": FIELDS,
            "counts": tally(rows),
            "disagreements": {"rule": "power=line with location underground/underwater/tunnel, or power=cable "
                                      "with location overground/overhead/surface/bridge; [row, power, location]",
                              "rows": disagree},
            "rows": rows,
        }
        files[name] = dumps(doc)
        summary.append({"kv": kv, "file": name, "features": n, "placement": doc["counts"]["placement"],
                        "location": doc["counts"]["location"], "osm_id": ids, "disagreements": len(disagree)})
    manifest = {
        "schema": "gridatlas.line-tags-release.v1",
        "release": stamp,
        "status": STATUS,
        "purpose": ("Per line section of the atlas-v9 line files: the OpenStreetMap placement tags as mapped "
                    "(power, location, tunnel, layer) and circuit tags (cables, circuits, ref), \"unknown\" where "
                    "absent, keyed by row. A side file: no geometry is copied."),
        "licence": LICENCE,
        "attribution": ATTRIBUTION,
        "source": {"repository": V7_REPO, "commit": V7_COMMIT, "directory": V7_DIR, "extract_rule": V7_RULE,
                   "upstream": "OpenStreetMap via the Overpass API, as extracted for GridAtlas v7"},
        "applies_to_release": V9_RELEASE,
        "built_by": "tools/release-data/line-tags/build.py",
        "rebuild": "python3 tools/release-data/line-tags/build.py --v7-repo <clone of Ventusltd/globalgrid2050> --check data/line-tags/" + stamp,
        "placement_rule": PLACEMENT_RULE,
        "consumers_switch_over": "in later work; nothing reads this release yet",
        "files": [],
        "summary": summary,
    }
    for name, data in sorted(files.items()):
        manifest["files"].append({"path": name, "bytes": len(data), "sha256": sha256(data)})
    files["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--v7-repo", required=True, help="local clone of Ventusltd/globalgrid2050 containing the pinned commit")
    ap.add_argument("--root", default=".", help="GridAtlas repository root (default: current directory)")
    ap.add_argument("--osm-ids", help="directory of grid_<kv>kv.overpass.json files with element ids (optional)")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--out", help="write the release into this new directory (data/line-tags/<stamp>)")
    g.add_argument("--check", help="rebuild and compare byte for byte with this release directory")
    a = ap.parse_args(argv)
    target = (a.out or a.check).rstrip("/")
    stamp = os.path.basename(target)
    if not (len(stamp) == 12 and stamp.isdigit()):
        print(f"stop: the release directory must end in a 12-digit UTC stamp, got {stamp!r}", file=sys.stderr)
        return 2
    if a.out and os.path.exists(target) and os.listdir(target):
        print(f"stop: {target} exists and is not empty; releases are added, never rewritten", file=sys.stderr)
        return 1
    try:
        files = build(a.root, a.v7_repo, stamp, a.osm_ids)
    except Stop as e:
        print(f"stop: {e}", file=sys.stderr)
        return 1
    if a.out:
        os.makedirs(target, exist_ok=True)
        for name, data in files.items():
            with open(os.path.join(target, name), "wb") as f:
                f.write(data)
        print(f"wrote {len(files)} files to {target}")
        return 0
    bad = []
    present = set(os.listdir(target)) if os.path.isdir(target) else set()
    for name, data in files.items():
        p = os.path.join(target, name)
        if not os.path.exists(p):
            bad.append(f"{name}: missing")
        else:
            with open(p, "rb") as f:
                if f.read() != data:
                    bad.append(f"{name}: differs from a rebuild")
    bad += [f"{n}: not produced by the build" for n in sorted(present - set(files))]
    for line in bad:
        print(f"FAIL {line}")
    print("PASS rebuild equals the release byte for byte" if not bad else f"{len(bad)} problem(s)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
