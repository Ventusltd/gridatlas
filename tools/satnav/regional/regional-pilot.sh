#!/usr/bin/env bash
# ORIENT-17.1: reproducible regional pilot, isolated from GridAtlas and production.
set -euo pipefail
umask 022
ROOT="$(realpath -m "${1:?usage: bash regional-pilot.sh NEW_EMPTY_WORK_DIR}")"
[[ "$ROOT" != / && ! -e "$ROOT" ]] || { echo "Choose a new work directory" >&2; exit 2; }
mkdir -p "$ROOT/raw" "$ROOT/engine"
BASE=https://download.geofabrik.de/europe/united-kingdom/england/greater-london
PBF=greater-london-261101.osm.pbf
IMAGE=ghcr.io/valhalla/valhalla-scripted@sha256:8d455db95ac26b14f6cd1deddd2fdbee2be3fa7648b3fbb6eedc2874bfdf314a
NAME=orient17-london-$$
trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
date -u +%FT%TZ > "$ROOT/started.utc"
curl --fail --location --retry 2 --max-time 600 "$BASE/$PBF" -o "$ROOT/raw/$PBF"
curl --fail --location --retry 2 --max-time 60 "$BASE/$PBF.md5" -o "$ROOT/raw/$PBF.md5"
expected="$(awk 'NR==1 {print $1}' "$ROOT/raw/$PBF.md5")"
[[ "$expected" =~ ^[0-9a-fA-F]{32}$ ]] || exit 3
actual="$(md5sum "$ROOT/raw/$PBF" | cut -d' ' -f1)"
[[ "${expected,,}" == "$actual" ]] || { echo "Source MD5 mismatch" >&2; exit 3; }
sha="$(sha256sum "$ROOT/raw/$PBF" | cut -d' ' -f1)"
# Optional frozen SHA supplied by subsequent builds; never substitute a moving latest extract.
[[ -z "${EXPECTED_PBF_SHA256:-}" || "$sha" == "$EXPECTED_PBF_SHA256" ]] || exit 4
python3 - "$ROOT" "$BASE/$PBF" "$sha" "$actual" "$IMAGE" <<'PY'
import json, pathlib, sys, datetime
r=pathlib.Path(sys.argv[1])
p=next(r.joinpath("raw").glob("*.pbf"))
manifest=dict(schema=1, region="GB-Greater-London", source_url=sys.argv[2],
    archive_date="2026-11-01", fetched_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    source_sha256=sys.argv[3], source_md5=sys.argv[4], source_bytes=p.stat().st_size,
    engine_image=sys.argv[5], engine_platform="linux/amd64",
    licence="ODbL-1.0", attribution="OpenStreetMap contributors; Geofabrik extract",
    licence_url="https://www.openstreetmap.org/copyright", graph_status="NOT_VERIFIED")
(r/"source-manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
PY
# Build from the verified local bytes; no second source download.
cp "$ROOT/raw/$PBF" "$ROOT/engine/$PBF"
docker pull --platform linux/amd64 "$IMAGE"
docker run -d --name "$NAME" --platform linux/amd64 -p 127.0.0.1::8002 \
  -e server_threads=2 -e use_default_speeds_config=False -v "$ROOT/engine:/custom_files" "$IMAGE" > "$ROOT/container.id"
PORT="$(docker port "$NAME" 8002/tcp | awk -F: 'NR==1 {print $NF}')"
[[ "$PORT" =~ ^[0-9]+$ ]] || exit 5
# Public landmark pair, no private survey positions.
URL="http://127.0.0.1:$PORT"
ready=0
for ((i=0;i<180;i++)); do
  if curl -fsS --max-time 3 "$URL/status" > "$ROOT/status.json"; then ready=1; break; fi
  [[ "$(docker inspect -f '{{.State.Running}}' "$NAME")" == true ]] || break
  sleep 5
done
docker logs "$NAME" > "$ROOT/engine.log" 2>&1 || true
[[ "$ready" == 1 ]] || { echo "Engine not ready; inspect engine.log" >&2; exit 6; }
for mode in pedestrian auto; do
  payload="$(printf '{"locations":[{"lat":51.5074,"lon":-0.1278},{"lat":51.513,"lon":-0.117}],"costing":"%s","units":"kilometers","shape_format":"geojson"}' "$mode")"
  curl -fsS --max-time 30 -H 'Content-Type: application/json' --data "$payload" "$URL/route" > "$ROOT/$mode.json"
done
python3 - "$ROOT" <<'PY'
import json, pathlib, sys
r=pathlib.Path(sys.argv[1])
for mode in ("pedestrian","auto"):
    trip=json.loads((r/(mode+".json")).read_text())["trip"]
    assert trip["status"]==0 and trip["summary"]["length"]>0 and trip["legs"], mode
print("Two real-provider smoke responses validated; NOT route optimality or access acceptance.")
PY
du -sb "$ROOT/raw" "$ROOT/engine" > "$ROOT/storage-bytes.txt"
docker stats --no-stream "$NAME" > "$ROOT/container-stats.txt"
date -u +%FT%TZ > "$ROOT/finished.utc"
