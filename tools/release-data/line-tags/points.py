#!/usr/bin/env python3
"""Mapped points of every line section mapped as overhead, as a delta-coded side file.

The atlas-v9 line files moved their vertices off the source's nodes (rounded and
simplified), so a consumer cannot tell from them where the mapped points are. The
GridAtlas v7 files hold each way's nodes as OpenStreetMap has them. This tool writes,
for every row of the atlas-v9 line file whose OpenStreetMap power tag is "line"
(placement "overhead" in the line-tags release), the source's points in order,
lossless at 1e-7 degrees, delta-coded, keyed by the same row number. Nothing is
inferred and nothing is added between points.

    python3 tools/release-data/line-tags/points.py --v7-repo <globalgrid2050 clone> --out data/line-points/<stamp>
    python3 tools/release-data/line-tags/points.py --v7-repo <clone> --check data/line-points/<stamp>

Python standard library only; no network. Run from the repository root. The join
and its checks are the ones in build.py (same pinned blobs, stop on any mismatch).
"""

import argparse
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402

SCHEMA = "gridatlas.line-points.v1"
SCALE = 10_000_000  # the v7 coordinates have at most 7 decimals: exact at this scale
TAGS_RELEASE = "data/line-tags/202612061840"
WHAT_A_POINT_IS = (
    "A point is a mapped vertex (node) of an OpenStreetMap way tagged power=line, in the order "
    "the way lists them. On an overhead line such a vertex is usually a tower or pole, but this "
    "file does not say so: the node's own tags (power=tower, power=pole) are not in the source "
    "extract, so a point here is not a surveyed or tagged tower. No point is added, moved or "
    "inferred, and nothing lies between two points.")
ENCODING = (
    f"Each row is [row, lon0, lat0, dlon1, dlat1, dlon2, dlat2, ...]: integers in units of "
    f"1/{SCALE} degree (WGS84). The first pair is absolute; each later pair is the difference "
    f"from the point before. Decode: lon = running sum of the lon terms / {SCALE}, the same for "
    f"lat. [row, \"unknown\"] means the source has no usable geometry for that row.")


def encode(coords):
    out, px, py = [], 0, 0
    for x, y in coords:
        ix, iy = round(x * SCALE), round(y * SCALE)
        if ix / SCALE != x or iy / SCALE != y:
            raise build.Stop(f"coordinate {x},{y} is not exact at 1e-7 degrees")
        out += [ix - px, iy - py]
        px, py = ix, iy
    return out


def decode(ints):
    pts, x, y = [], 0, 0
    for i in range(0, len(ints), 2):
        x += ints[i]
        y += ints[i + 1]
        pts.append([x / SCALE, y / SCALE])
    return pts


def dumps(obj):
    head = {k: v for k, v in obj.items() if k != "rows"}
    text = json.dumps(head, ensure_ascii=False, indent=1)[:-2]
    lines = ",\n".join(json.dumps(r, separators=(",", ":")) for r in obj["rows"])
    return (text + ',\n "rows": [\n' + lines + "\n ]\n}\n").encode("utf-8")


def build_points(root, v7_repo, stamp):
    files, summary = {}, []
    for kv, v9_blob, v7_blob, n in build.FILES:
        v7_path, v7_data = build.read_v7(v7_repo, kv, v7_blob)
        v9_path, v9_data = build.read_v9(root, kv, v9_blob)
        v7_feats = json.loads(v7_data)["features"]
        v9_feats = json.loads(v9_data)["features"]
        tag_rows, _, _ = build.join(kv, v7_feats, v9_feats, None)  # same checks, stops on mismatch
        rows, points, unknown, cables = [], 0, 0, 0
        for r, f in zip(tag_rows, v7_feats):
            if r[-1] != "overhead":
                cables += 1
                continue
            g = f.get("geometry") or {}
            c = g.get("coordinates") if g.get("type") == "LineString" else None
            if not c or len(c) < 2:
                rows.append([r[0], build.UNKNOWN])
                unknown += 1
                continue
            rows.append([r[0]] + encode(c))
            points += len(c)
        name = f"grid_{kv}kv.points.json"
        doc = {
            "schema": SCHEMA,
            "release": stamp,
            "status": build.STATUS,
            "licence": build.LICENCE,
            "attribution": build.ATTRIBUTION,
            "what_a_point_is": WHAT_A_POINT_IS,
            "applies_to": {"path": v9_path, "git_blob": v9_blob, "sha256": build.sha256(v9_data), "features": n},
            "tags_from": {"repository": build.V7_REPO, "commit": build.V7_COMMIT, "path": v7_path,
                          "git_blob": v7_blob, "sha256": build.sha256(v7_data), "extract_rule": build.V7_RULE},
            "rows_included": (f"Only rows whose OpenStreetMap power tag is \"line\" (placement \"overhead\" in "
                              f"{TAGS_RELEASE}). A row not listed here is not mapped as an overhead line; "
                              f"it gets no points from this file."),
            "join": "row is the feature's 0-based index in applies_to; the join and its checks are those of the line-tags release.",
            "encoding": ENCODING,
            "scale": SCALE,
            "counts": {"features": n, "overhead_rows": len(rows), "rows_unknown_geometry": unknown,
                       "points": points, "rows_not_overhead": cables},
            "rows": rows,
        }
        files[name] = dumps(doc)
        summary.append({"kv": kv, "file": name, **doc["counts"]})
    manifest = {
        "schema": "gridatlas.line-points-release.v1",
        "release": stamp,
        "status": build.STATUS,
        "purpose": ("For every line section of the atlas-v9 line files mapped as an overhead line, its mapped "
                    "points in order, as the source has them, keyed by row. A side file: the line files are "
                    "not copied or changed."),
        "what_a_point_is": WHAT_A_POINT_IS,
        "licence": build.LICENCE,
        "attribution": build.ATTRIBUTION,
        "source": {"repository": build.V7_REPO, "commit": build.V7_COMMIT, "directory": build.V7_DIR,
                   "extract_rule": build.V7_RULE,
                   "upstream": "OpenStreetMap via the Overpass API, as extracted for GridAtlas v7"},
        "applies_to_release": build.V9_RELEASE,
        "companion": TAGS_RELEASE,
        "built_by": "tools/release-data/line-tags/points.py",
        "rebuild": f"python3 tools/release-data/line-tags/points.py --v7-repo <clone of Ventusltd/globalgrid2050> --check data/line-points/{stamp}",
        "consumers_switch_over": "in later work; nothing reads this release yet",
        "files": [],
        "summary": summary,
    }
    for name, data in sorted(files.items()):
        manifest["files"].append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    files["manifest.json"] = (json.dumps(manifest, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--v7-repo", required=True)
    ap.add_argument("--root", default=".")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--out")
    g.add_argument("--check")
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
        files = build_points(a.root, a.v7_repo, stamp)
    except build.Stop as e:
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
            continue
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
