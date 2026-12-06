"""HOMING-46 (PILOTNAV M2) step 1.2 probe (resume variant): an explicit "Resume follow" tap during a flight wins: does a programmatic camera flight pause SatNav GPS follow
in the R02 camera (satnav-waypoint-map) of a given generation, and does a GPS fix during the flight
move the camera? Simulated GPS in Chromium; NOT device evidence, NOT acceptance.

Env: ORIENT_GENERATION (default 202612041613), M2_PORT (default 8873), ORIENT_BROWSER (chromium).
PILOTNAV=1 additionally drives the flight through window.__GRIDATLAS_PILOTNAV__.flight.flyTo
(when composed) instead of a bare map.flyTo.
Exit 0 = follow is paused by the flight AND the in-flight fix does not move the camera."""
import json
import os
import sys
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

here = Path(__file__).resolve().parent.parent / 'satnav' / 'compact-browser.py'
GPS = run_path(str(here))['GPS_SPY']
generation = os.environ.get('ORIENT_GENERATION', '202612041613')
port = os.environ.get('M2_PORT', '8873')
site = f'http://127.0.0.1:{port}/atlas/v/{generation}/'
S = "document.querySelector('#satnav-compact')?.satnavSurvey"
HOME = [-0.12, 51.5]
FAR = [-1.2577, 51.752]  # Oxford, ~83 km away

with sync_playwright() as p:
    browser = getattr(p, os.environ.get('ORIENT_BROWSER', 'chromium')).launch()
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    ctx.add_init_script(GPS)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(site, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(f"()=>{S}?.getMap?.()?.getLayer('l-sat')", timeout=120000)
    if not page.locator('#satnav-compact').is_visible():
        page.locator('#satnav-toggle').tap()
    page.locator('#satnav-location').tap()
    page.evaluate('a=>window.__lineGpsTest.emit(a,3)', HOME)
    page.wait_for_function(f"()=>{S}.isFollowing()&&{S}.getFix()", timeout=10000)
    page.wait_for_timeout(300)
    before = page.evaluate(f"()=>({{following:{S}.isFollowing(),center:{S}.getMap().getCenter().toArray(),watches:window.__lineGpsTest.records.starts.length-window.__lineGpsTest.records.stops.length}})")
    via = 'map.flyTo'  # resume variant needs PILOTNAV=1
    if os.environ.get('PILOTNAV') == '1':
        via = 'pilotnav.flight.flyTo'
        page.evaluate("a=>{window.__m2flight=window.__GRIDATLAS_PILOTNAV__.flight.flyTo(a[1],a[0],{zoom:14,fast:true,source:'m2-probe'}).then(r=>({ok:true,r}),e=>({ok:false,e:String(e)}));}", FAR)
    else:
        page.evaluate(f"a=>{{const m={S}.getMap();m.flyTo({{center:a,zoom:14,duration:4000,essential:true}});}}", FAR)
    page.wait_for_timeout(600)
    mid = page.evaluate(f"()=>({{following:{S}.isFollowing(),moving:{S}.getMap().isMoving(),holder:window.__GRIDATLAS_PILOTNAV__?.camera?.holder?.()??null,label:document.querySelector('#satnav-location').textContent}})")
    page.locator('#satnav-location').tap()
    page.evaluate('a=>window.__lineGpsTest.emit(a,3)', HOME)
    page.wait_for_timeout(400)
    flight = page.evaluate("()=>window.__m2flight||null")
    end = page.evaluate(f"()=>({{following:{S}.isFollowing(),moving:{S}.getMap().isMoving(),center:{S}.getMap().getCenter().toArray(),holder:window.__GRIDATLAS_PILOTNAV__?.camera?.holder?.()??null,watches:window.__lineGpsTest.records.starts.length-window.__lineGpsTest.records.stops.length}})")
    browser.close()
    checks = {
        'flight paused follow (label Resume follow)': mid['following'] is False and mid['label'] == 'Resume follow',
        'Resume follow tap cancels the flight': flight is not None and flight.get('ok') is False and 'cancel' in flight.get('e', ''),
        'follow resumed and camera on the fix': end['following'] is True and abs(end['center'][0]-HOME[0]) < 1e-7 and abs(end['center'][1]-HOME[1]) < 1e-7,
        'camera idle afterwards': end['moving'] is False and end['holder'] in (None, 'follow'),
        'one GPS watch': end['watches'] == 1,
        'no page error': not errors,
    }
    print('HOMING-46 resume-during-flight', generation, json.dumps({'before': before, 'mid': mid, 'end': end, 'flight': flight, 'errors': errors[:3]}), flush=True)
    for k, v in checks.items():
        print(('PASS ' if v else 'FAIL ') + k, flush=True)
    sys.exit(0 if all(checks.values()) else 1)
