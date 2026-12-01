"""Build a map-ready snapshot from an authorised UKPN Secondary Sites GeoJSON export.

No credentials, raw customer data, or synthetic coordinates are committed.
Run only after checking the export's redistribution licence and date.
"""
import argparse
import hashlib
import json
import math
from datetime import date
from pathlib import Path

SOURCE = "UKPN secondary sites"

def build(raw):
    if raw.get("type") != "FeatureCollection":
        raise ValueError("expected GeoJSON FeatureCollection")
    out, seen = [], set()
    for feature in raw["features"]:
        p = feature.get("properties") or {}
        geometry = feature.get("geometry") or {}
        c = geometry.get("coordinates")
        site = p.get("functionallocation")
        if not isinstance(site, str) or not site.strip():
            raise ValueError("missing UKPN functional location")
        site = site.strip()
        if site in seen:
            raise ValueError("duplicate UKPN functional location: " + site)
        if geometry.get("type") != "Point" or not isinstance(c, list) or len(c) != 2:
            raise ValueError("missing WGS84 point for " + site)
        if not all(type(v) in (int, float) and math.isfinite(v) for v in c):
            raise ValueError("invalid coordinate")
        if not (-11 <= c[0] <= 3 and 49.5 <= c[1] <= 61.5):
            raise ValueError("coordinate outside GB bounds")
        seen.add(site)
        out.append({"type": "Feature", "id": site,
                    "geometry": {"type": "Point", "coordinates": c},
                    "properties": {"site_id": site, "source": SOURCE,
                                   "asset_class": "secondary_substation"}})
    if not 1 <= len(out) <= 150000:
        raise ValueError("invalid site count")
    return {"type": "FeatureCollection", "features": sorted(out, key=lambda f: f["id"])}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    parser.add_argument("--snapshot-date", required=True, type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=Path("data"))
    parser.add_argument("--confirm-redistribution", action="store_true", required=True)
    args = parser.parse_args()
    fc = build(json.loads(args.export.read_text(encoding="utf-8-sig")))
    data = (json.dumps(fc, ensure_ascii=True, separators=(",", ":"), sort_keys=True) + "\n").encode()
    if len(data) > 30000000:
        raise ValueError("snapshot exceeds browser byte budget")
    manifest = {"schema": "gridatlas.ukpn-secondary-sites.v1", "source": SOURCE,
                "licence": "CC BY 4.0", "snapshot_date": args.snapshot_date.isoformat(),
                "count": len(fc["features"]), "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest()}
    args.output.mkdir(parents=True, exist_ok=True)
    for name, contents in (("ukpn-secondary-sites.geojson", data),
                           ("ukpn-secondary-sites.manifest.json",
                            (json.dumps(manifest, indent=2) + "\n").encode())):
        target = args.output / name
        temp = target.with_suffix(target.suffix + ".tmp")
        temp.write_bytes(contents)
        temp.replace(target)
    print(json.dumps(manifest, indent=2))

if __name__ == "__main__":
    main()
