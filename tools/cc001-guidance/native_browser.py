"""CC-001 browser acceptance harness. Real GridAtlas, existing GPS boundary only.

Run with an A03/A05/A06-approved fixture and explicit immutable candidate URL.
No browser traffic interception, no replacement map/provider, no fake route.
Partial source samples are intentionally excluded from navigational acceptance.
"""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path
from runpy import run_path
from urllib.parse import urlsplit, urljoin

ROOT = Path(__file__).resolve().parents[2]
HEX = re.compile(r"^[0-9a-f]{64}$")
SHA = re.compile(r"^[0-9a-f]{40}$")
ARRIVAL = re.compile(r"\barrived\b", re.I)
DISTANCE = re.compile(r"(\d+(?:\.\d+)?)\s*(km|m)\s+remaining\b", re.I)
TURN = re.compile(r"\bturn (left|right)\b", re.I)
ROUTE_SOURCE = "satnav-active-walking-route"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def point(p):
    return (isinstance(p, list) and len(p) == 2
            and all(type(v) in (int, float) and math.isfinite(v) for v in p)
            and abs(p[0]) <= 180 and abs(p[1]) <= 90)


def distance(a, b):
    x, y = map(math.radians, a)
    u, v = map(math.radians, b)
    h = math.sin((v-y)/2)**2 + math.cos(y)*math.cos(v)*math.sin((u-x)/2)**2
    return 6371008.8 * 2 * math.asin(min(1, math.sqrt(h)))


def validate_fixture(f, *, diagnostic=False):
    require(f.get("schema") == "cc001.native-browser-fixture.v1", "fixture schema")
    require(SHA.fullmatch(f.get("commit", "")), "exact candidate commit required")
    require(HEX.fullmatch(f.get("manifest_sha256", "")), "manifest pin required")
    require(HEX.fullmatch(f.get("composition_sha256", "")), "composition pin required")
    u = urlsplit(f.get("manifest_url", ""))
    require(u.scheme == "https" and bool(u.hostname) and not u.username and not u.password
            and not u.query and not u.fragment, "immutable manifest URL required")
    require(isinstance(f.get("partitions"), list) and bool(f["partitions"]), "partition pins required")
    urls = set()
    for part in f["partitions"]:
        u = urlsplit(part.get("url", ""))
        require(u.scheme == "https" and bool(u.hostname) and not u.username and not u.password
                and not u.query and not u.fragment and part["url"] not in urls, "immutable unique shard URL required")
        urls.add(part["url"])
        require(HEX.fullmatch(part.get("sha256", "")), "partition digest required")
        require(type(part.get("bytes")) is int and 0 < part["bytes"] <= 8*1024*1024, "partition byte cap")
        require(type(part.get("rows")) is int and part["rows"] > 0, "partition row count required")
    require(isinstance(f.get("coverage_evidence"), str) and f["coverage_evidence"],
            "independent coverage evidence required")
    require(f.get("coverage") in ("complete", "partial"), "coverage classification")
    require((diagnostic and f["coverage"] == "partial") or (not diagnostic and f["coverage"] == "complete"),
            "diagnostic requires partial; navigation requires complete coverage")
    require(point(f.get("origin")) and point(f.get("target")), "invalid endpoint")
    require(distance(f["origin"], f["target"]) > 20, "route endpoints too close")
    if diagnostic:
        return f
    steps = f.get("observations")
    require(isinstance(steps, list) and len(steps) >= 6, "walking observations required")
    seen = set()
    for step in steps:
        require(point(step.get("at")), "invalid observation")
        require(type(step.get("wait_ms")) is int and 1000 <= step["wait_ms"] <= 2500,
                "distinct arrival/GPS cadence required")
        require(type(step.get("accuracy_m")) in (float, int)
                and 0 < step["accuracy_m"] <= 10, "bounded GPS accuracy")
        if "instruction" in step:
            require(step["instruction"] in ("left", "right"), "unknown turn")
            seen.add(step["instruction"])
        if "remaining_max_m" in step:
            require(type(step["remaining_max_m"]) in (float, int)
                    and math.isfinite(step["remaining_max_m"])
                    and step["remaining_max_m"] >= 0, "invalid distance bound")
    require(seen == {"left", "right"}, "fixture must exercise both turns")
    require(all(distance(s["at"], f["target"]) <= 4 for s in steps[-3:]),
            "three final destination fixes required")
    require(not any(s.get("instruction") for s in steps[-3:]), "arrival/turn conflict")
    require(steps[-2]["wait_ms"] + steps[-1]["wait_ms"] >= 2000, "arrival span")
    require(type(f.get("expected_route_m")) in (int, float)
            and math.isfinite(f["expected_route_m"]) and f["expected_route_m"] > 20,
            "independent route distance oracle required")
    return f


def check_site(url, commit):
    u = urlsplit(url)
    require(not u.username and not u.password and not u.fragment, "unsafe test URL")
    require(u.scheme == "https" or (u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost")),
            "HTTPS or local CI origin required")
    require("/atlas/v/" in u.path and u.path.rstrip("/").split("/")[-1] not in ("v", "latest"),
            "explicit isolated composition URL required")
    require(SHA.fullmatch(commit), "exact commit required")


def remaining(text):
    m = DISTANCE.search(text)
    if not m:
        raise ValueError("no numeric remaining distance in native guidance: " + text)
    return float(m[1]) * (1000 if m[2].lower() == "km" else 1)


def route_length(coords):
    require(isinstance(coords, list) and len(coords) >= 2 and all(point(p) for p in coords),
            "native route geometry invalid")
    return sum(distance(a,b) for a,b in zip(coords, coords[1:]))


def check_browser(browser, engine, viewport, site, fixture, out, diagnostic):
    from playwright.sync_api import expect
    # The pre-existing GridAtlas GPS boundary spy is the only substituted sensor.
    compact = run_path(str(ROOT / "tools/satnav/compact-browser.py"))
    with browser.new_context(viewport=viewport, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(compact["GPS_SPY"])
        page = ctx.new_page()
        errors, observations, responses = [], [], []
        page.on("response", lambda res: responses.append(res) if res.url in {p["url"] for p in fixture["partitions"]} else None)
        page.on("pageerror", lambda err: errors.append(str(err)))
        label = f"{engine}-{viewport['width']}x{viewport['height']}"
        receipt = {"engine": engine, "viewport": viewport, "commit": fixture["commit"],
                   "manifest_sha256": fixture["manifest_sha256"], "coverage": fixture["coverage"],
                   "status": "fail", "classification": "diagnostic" if diagnostic else "navigation",
                   "observations": observations, "page_errors": errors}
        try:
            response = page.goto(site, wait_until="domcontentloaded", timeout=90000)
            require(response is not None and response.ok, "candidate HTTP response failed")
            composition_url = urljoin(site.split("?")[0].rstrip("/")+"/", "current.json")
            comp = ctx.request.get(composition_url, timeout=30000)
            require(comp.ok and hashlib.sha256(comp.body()).hexdigest() == fixture["composition_sha256"],
                    "served composition does not match pinned candidate")
            manifest = ctx.request.get(fixture["manifest_url"], timeout=30000)
            require(manifest.ok and hashlib.sha256(manifest.body()).hexdigest() == fixture["manifest_sha256"],
                    "served data manifest does not match fixture pin")
            page.wait_for_function("""() => {
              const p=document.querySelector('#satnav-compact'),m=window.__GRIDATLAS_V9_MAP__;
              return !!m?.getLayer('l-sat') && p?.satnavSurvey?.getMap()===m &&
                !!document.querySelector('#gridatlas-menu-bar') &&
                !!document.querySelector('#satnav-walk-start');
            }""", timeout=120000)
            # Retain references only for equality checks, not to modify application state.
            page.evaluate("""() => {
              window.__cc001TestMap=window.__GRIDATLAS_V9_MAP__;
              window.__cc001TestRuntime=window.__GRIDATLAS_DUCKDB_RUNTIME__;
            }""")
            menu_ids = page.locator('#gridatlas-menu-bar button').count()
            require(menu_ids > 0, "missing native menu")
            require(page.locator('#map canvas.maplibregl-canvas').count() == 1, "unexpected map canvas count")
            panel = page.locator('#satnav-compact')
            if not panel.is_visible():
                page.locator('#satnav-toggle').tap()
            expect(panel).to_be_visible()
            page.evaluate("pts => document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)",
                          [fixture["origin"], fixture["target"]])
            page.locator('#satnav-walk-mode').select_option('walking')
            guide = page.locator('#satnav-walk-guidance')
            start = page.locator('#satnav-walk-start')
            if diagnostic:
                # Partial coverage must not be presented as a usable route. A disabled
                # start is acceptable; otherwise exercise the native provider and demand
                # a real unavailable state. Never promote a diagnostic graph.
                if start.is_enabled():
                    start.tap()
                    page.evaluate("p=>window.__lineGpsTest.emit(p,4)", fixture["origin"])
                    expect(guide).to_contain_text(re.compile("unavailable|incomplete|coverage", re.I), timeout=45000)
                route = page.evaluate("""id => window.__GRIDATLAS_V9_MAP__.getSource(id)
                   ?.serialize()?.data?.features || []""", ROUTE_SOURCE)
                require(not route, "partial coverage rendered a navigable route")
            else:
                expect(start).to_be_enabled()
                start.tap()
                page.evaluate("p=>window.__lineGpsTest.emit(p,4)", fixture["origin"])
                expect(guide).to_contain_text("remaining", timeout=45000)
                page.wait_for_function("""id => {
                  const m=window.__GRIDATLAS_V9_MAP__,s=m.getSource(id);
                  return !!m.getLayer(id) && s?.serialize()?.data?.features?.some(f=>f.geometry?.type==='LineString');
                }""", arg=ROUTE_SOURCE, timeout=45000)
                coords = page.evaluate("""id => window.__GRIDATLAS_V9_MAP__.getSource(id)
                  .serialize().data.features.find(f=>f.geometry.type==='LineString').geometry.coordinates""", ROUTE_SOURCE)
                metres = route_length(coords)
                require(distance(coords[0], fixture["origin"]) <= 15 and
                        distance(coords[-1], fixture["target"]) <= 15, "native route endpoint mismatch")
                require(abs(metres-fixture["expected_route_m"]) <= max(5, fixture["expected_route_m"]*.03),
                        "route differs from independent distance oracle")
                receipt["route_m"] = metres
                before = remaining(guide.inner_text())
                receipt["initial_remaining_m"] = before
                for i, step in enumerate(fixture["observations"]):
                    page.wait_for_timeout(step["wait_ms"])
                    page.evaluate("s=>window.__lineGpsTest.emit(s.at,s.accuracy_m)", step)
                    if step.get("instruction"):
                        expect(guide).to_contain_text("Turn "+step["instruction"], timeout=5000)
                    if i == len(fixture["observations"])-1:
                        expect(guide).to_contain_text(ARRIVAL, timeout=5000)
                    else:
                        require(not ARRIVAL.search(guide.inner_text()), "premature arrival")
                    text = guide.inner_text()
                    item = {"index": i, "text": text}
                    if not ARRIVAL.search(text):
                        item["remaining_m"] = remaining(text)
                        if "remaining_max_m" in step:
                            require(item["remaining_m"] <= step["remaining_max_m"], "remaining distance bound")
                    observations.append(item)
                require(any(x.get("remaining_m", before) < before-10 for x in observations),
                        "remaining distance did not decrease")
                require(page.evaluate("window.__lineGpsTest.records.starts") == [1], "duplicate GPS watch")
                page.locator('#satnav-walk-stop').tap()
                require(page.evaluate("window.__lineGpsTest.records.stops") == [1], "GPS watch not cleared")
            # Network response and actual runtime readback receipt are separate checks.
            # Proposed A06 contract: receipt must come from real existing WASM queries.
            trace = page.wait_for_function("""() => {
              const t=window.__GRIDATLAS_CC001_DIAGNOSTIC__;
              return t?.schema==='cc001.native-road-readback.v1' && t.status==='complete' ? t : null;
            }""", timeout=45000).json_value()
            require(trace.get("manifest_sha256") == fixture["manifest_sha256"] and
                    trace.get("coverage") == fixture["coverage"] and
                    trace.get("navigation_eligible") is (not diagnostic), "runtime receipt identity/coverage mismatch")
            expected = {p["sha256"]:p for p in fixture["partitions"]}
            observed = trace.get("partitions", [])
            require(len(observed)==len(expected) and {p.get("sha256") for p in observed}==set(expected),
                    "readback partition set mismatch")
            for p in observed:
                wanted = expected[p["sha256"]]
                require(p.get("rows")==wanted["rows"] and p.get("bytes")==wanted["bytes"] and
                        p.get("verified_buffer") is True, "actual WASM readback mismatch")
                matching = [r for r in responses if r.url==wanted["url"] and r.ok]
                require(bool(matching), "partition was not fetched by native page")
                body = matching[-1].body()
                require(len(body)==wanted["bytes"] and hashlib.sha256(body).hexdigest()==wanted["sha256"],
                        "native page response does not match pinned partition")
            require(page.evaluate("!!window.__GRIDATLAS_DUCKDB_RUNTIME__?.promise"), "shared DuckDB broker absent")
            receipt["readback"] = trace
            require(page.evaluate("""() => window.__GRIDATLAS_V9_MAP__===window.__cc001TestMap &&
              (!window.__cc001TestRuntime || window.__GRIDATLAS_DUCKDB_RUNTIME__===window.__cc001TestRuntime)"""),
                    "shared native map/runtime replaced")
            require(page.locator('#gridatlas-menu-bar button').count() == menu_ids, "native menu inventory changed")
            require(not errors, "uncaught page errors: "+str(errors))
            receipt["status"] = "pass"
        except Exception as exc:
            receipt["error"] = str(exc)
        finally:
            try:
                page.screenshot(path=str(out / (label+".png")), timeout=10000)
            except Exception as exc:
                receipt["screenshot_error"] = str(exc)
            (out / (label+".json")).write_text(json.dumps(receipt, indent=2)+"\n")
        return receipt


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--site", required=True)
    p.add_argument("--fixture", required=True, type=Path)
    p.add_argument("--fixture-sha256", required=True)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--browser", choices=("chromium","webkit"), action="append")
    p.add_argument("--diagnostic", action="store_true")
    a = p.parse_args()
    raw = a.fixture.read_bytes()
    require(hashlib.sha256(raw).hexdigest() == a.fixture_sha256, "fixture digest mismatch")
    fixture = validate_fixture(json.loads(raw), diagnostic=a.diagnostic)
    check_site(a.site, fixture["commit"])
    a.out.mkdir(parents=True, exist_ok=False)
    from playwright.sync_api import sync_playwright
    results = []
    with sync_playwright() as pw:
        for engine in a.browser or ["chromium","webkit"]:
            options = {"args":["--use-gl=angle","--use-angle=swiftshader","--enable-webgl",
                               "--enable-unsafe-swiftshader"]} if engine=="chromium" else {}
            try:
                browser = getattr(pw, engine).launch(**options)
                try:
                    for width,height in ((390,664),(664,390)):
                        results.append(check_browser(browser,engine,{"width":width,"height":height},
                                                     a.site,fixture,a.out,a.diagnostic))
                finally:
                    browser.close()
            except Exception as exc:
                results.append({"engine":engine,"status":"fail","error":str(exc)})
    summary = {"schema":"cc001.native-browser-receipt.v1","site":a.site,
               "fixture_sha256":a.fixture_sha256,"commit":fixture["commit"],
               "classification":"diagnostic" if a.diagnostic else "navigation",
               "results":results,"all_pass":bool(results) and all(r["status"]=="pass" for r in results)}
    (a.out/"summary.json").write_text(json.dumps(summary,indent=2)+"\n")
    print(json.dumps(summary,indent=2))
    return 0 if summary["all_pass"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
