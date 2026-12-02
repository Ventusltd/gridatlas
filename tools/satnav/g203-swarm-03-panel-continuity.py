"""G203-SWARM-03: candidate-only, real composed application acceptance.
Start tools/satnav/serve.mjs 8873 from the exact checkout before running.
Simulation is not physical-device acceptance. No automatic reload or recovery.
"""
import json
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent
READY = run_path(str(ROOT / "convergence-browser.py"))["READY"]
GPS = run_path(str(ROOT / "compact-browser.py"))["GPS_SPY"]
URL = os.environ["G203_TEST_URL"]
VIEWS = [(320, 568), (393, 852), (852, 393), (1440, 900), (2560, 1440)]
SNAPSHOT = """() => {
  const p = document.querySelector('#satnav-compact'), api = p.satnavSurvey;
  return {pins:api.getPins(),endpoints:api.getEndpoints(),tracking:api.isTracking(),
          gps:window.__lineGpsTest.records,
          guidance:document.querySelector('#satnav-walk-guidance').textContent};
}"""
MEASURE = """() => {
  const box = id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};
  };
  const panel=box('satnav-compact'), access=box('satnav-access'), dock=box('g203-native-dock');
  const overlap=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.x,b.x))*
      Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.y,b.y));
  return {panel,access,dock,panelAccessOverlap:overlap(panel,access),
          panelDockOverlap:overlap(panel,dock),accessDockOverlap:overlap(access,dock)};
}"""

def scenario(browser, engine, w, h):
    with browser.new_context(viewport={"width":w,"height":h},has_touch=w<900,is_mobile=w<900) as ctx:
        ctx.add_init_script(GPS)
        page=ctx.new_page()
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(URL,wait_until="domcontentloaded",timeout=90000)
        page.wait_for_function(READY,timeout=120000)
        panel=page.locator("#satnav-compact")
        toggle=page.locator("#satnav-toggle")
        page.wait_for_function("()=>!!document.querySelector('#satnav-compact')?.satnavSurvey && !!document.querySelector('#satnav-walk-start') && !!document.querySelector('#g203-native-dock')",timeout=30000)
        if not panel.is_visible():
            toggle.click()
        page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[0.1,51.5],[0.1,51.505]])")
        page.locator("#satnav-walk-mode").select_option("direct")
        page.locator("#satnav-walk-start").click()
        page.evaluate("window.__lineGpsTest.emit([0.1,51.5001],4)")
        page.wait_for_function("()=>document.querySelector('#satnav-compact').satnavSurvey.isTracking() && !!document.querySelector('#satnav-compact').satnavSurvey.getFix() && !document.querySelector('#satnav-walk-stop').hidden",timeout=30000)
        before=page.evaluate(SNAPSHOT)
        assert before["guidance"].strip(),before
        assert len(before["gps"]["starts"])==1 and not before["gps"]["stops"],before
        for i in range(5):
            toggle.click()
            expect(panel).to_be_hidden()
            page.evaluate("i=>window.__lineGpsTest.emit([0.1,51.5002+i*.0001],4)",i)
            hidden=page.evaluate(SNAPSHOT)
            assert hidden["tracking"] and hidden["pins"]==before["pins"] and hidden["endpoints"]==before["endpoints"],hidden
            assert hidden["gps"]==before["gps"],hidden
            toggle.click()
            expect(panel).to_be_visible()
            expect(page.locator("#satnav-walk-stop")).to_be_visible()
            after=page.evaluate(SNAPSHOT)
            assert after["tracking"] and after["pins"]==before["pins"] and after["endpoints"]==before["endpoints"],after
            assert after["gps"]==before["gps"] and after["guidance"].strip(),after
        page.locator("#satnav-walk-stop").click()
        page.wait_for_function("()=>!document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
        stopped=page.evaluate(SNAPSHOT)
        assert len(stopped["gps"]["starts"])==1 and len(stopped["gps"]["stops"])==1,stopped
        assert stopped["pins"]==before["pins"] and stopped["endpoints"]==before["endpoints"],stopped
        disclosure=page.locator("#satnav-access")
        expect(disclosure).to_be_visible()
        if disclosure.evaluate("(e)=>e.open"):
            disclosure.locator("summary").click()
        collapsed=page.evaluate(MEASURE)
        disclosure.locator("summary").click()
        expect(disclosure).to_have_js_property("open",True)
        expanded=page.evaluate(MEASURE)
        print(json.dumps({"engine":engine,"viewport":[w,h],"walkTransitions":5,"collapsed":collapsed,"expanded":expanded,"pageErrors":errors}),flush=True)
        for m in (collapsed,expanded):
            assert m["panelAccessOverlap"]<=1 and m["panelDockOverlap"]<=1 and m["accessDockOverlap"]<=1,m
        assert not errors,errors

if __name__=="__main__":
    failures=[]
    with sync_playwright() as p:
        for engine in os.getenv("LINE_TEST_BROWSERS","chromium,webkit").split(","):
            opts={"args":["--use-gl=angle","--use-angle=swiftshader","--enable-webgl","--enable-unsafe-swiftshader"]} if engine=="chromium" else {}
            browser=getattr(p,engine).launch(**opts)
            try:
                for w,h in VIEWS:
                    try:
                        scenario(browser,engine,w,h)
                    except Exception as e:
                        failures.append((engine,w,h,str(e)))
                        print("FAIL",engine,w,h,str(e),flush=True)
            finally:
                browser.close()
    assert not failures,failures
