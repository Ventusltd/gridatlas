"""CLAUDE OPUS-2 audit of V9.223 (generation 202612041613): Field survey status message.
Expected to FAIL on b47d7b7. Simulated browser only; NOT device evidence, NOT acceptance.

Requires the preview server (node tools/satnav/serve.mjs 8873) and ORIENT_BROWSER.
No GPS or map tiles needed.

Defect: syncPerimeter() writes "Return to start on · perimeter not drawn: ..." when the
loop is on but the pins are not a simple polygon. Only the control click and satnav:pins
clear the message; the satnav:loop listener does not. When return-to-start is turned off
by any other path (setClosedLoop(false) from the API, or the walk's openSatnavGateJob at
202612041435-kuiper-r03-walk.js:95), the message keeps saying "Return to start on" while
the setting and the control say it is off.
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

generation = os.environ.get('ORIENT_GENERATION', '202612041613')
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
S = "document.querySelector('#satnav-compact')?.satnavSurvey"
BOWTIE = '[[-0.12,51.5],[-0.11,51.51],[-0.11,51.5],[-0.12,51.51]]'

with sync_playwright() as p:
    browser = getattr(p, os.environ.get('ORIENT_BROWSER', 'chromium')).launch()
    page = browser.new_page()
    page.goto(site, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(f"()=>{S}&&document.querySelector('#satnav-survey [data-loop]')&&document.querySelector('#satnav-walk-mode')", timeout=120000)
    state = lambda: page.evaluate(f"""()=>({{api:{S}.isClosedLoop(),
        control:document.querySelector('#satnav-survey [data-loop]').getAttribute('aria-pressed'),
        message:document.querySelector('#satnav-survey [data-message]').textContent}})""")
    page.evaluate(f"()=>{S}.replacePlan({BOWTIE})")
    page.evaluate("()=>{document.querySelector('#satnav-survey').open=true;document.querySelector('#satnav-survey [data-loop]').click();}")
    on = state()
    page.evaluate(f"()=>{S}.setClosedLoop(false)")
    off = state()
    browser.close()
    ok = on['api'] is True and off['api'] is False and off['control'] == 'false' and 'Return to start on' not in off['message']
    print('OPUS-2 V9.223 survey message', generation, json.dumps({'on': on, 'off': off}), flush=True)
    print('PASS' if ok else 'FAIL: message still claims return to start is on after it was turned off', flush=True)
    sys.exit(0 if ok else 1)
