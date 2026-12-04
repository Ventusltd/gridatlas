"""CLAUDE OPUS-2 audit of V9.222 (generation 202612041435): closed-loop authority.
Expected to FAIL on 915c114. Simulated browser only; NOT device evidence, NOT acceptance.

V9.222-only (V9.221 has no isClosedLoop). Requires the preview server (node tools/satnav/serve.mjs 8873) and ORIENT_BROWSER.
The scenarios use only the public panel API (satnavSurvey), the Field survey control and
the Undo/Delete buttons; they do not need GPS or map tiles.

1. API contract: setClosedLoop(true) returns true, yet the Field survey's satnav:loop
   listener vetoes it when the pins are not a simple polygon (a self-crossing walking route
   can still return to FROM). Afterwards isClosedLoop() is false.
2. Route replacement / waypoint editing: with return-to-start on, replacing the plan with a
   self-crossing route of the same pin count (FROM set, >= 3 pins, under the limit) silently
   turns return-to-start off, contrary to the camera's own persistence rule.
3. Control mirrors the setting: after a refused Close perimeter (no FROM) the control is
   aria-pressed=true while isClosedLoop() is false.
4. No silent return leg: in that state, Undo (an unrelated edit) turns return-to-start on
   via the survey's satnav:pins handler, and satnav:loop(true) is dispatched twice.
"""
import json
import os
import sys
from playwright.sync_api import sync_playwright

generation = os.environ.get('ORIENT_GENERATION', '202612041435')
site = f'http://127.0.0.1:8873/atlas/v/{generation}/'
S = "document.querySelector('#satnav-compact')?.satnavSurvey"
SQUARE = '[[-0.12,51.5],[-0.11,51.5],[-0.11,51.51],[-0.12,51.51]]'
BOWTIE = '[[-0.12,51.5],[-0.11,51.51],[-0.11,51.5],[-0.12,51.51]]'

with sync_playwright() as p:
    browser = getattr(p, os.environ.get('ORIENT_BROWSER', 'chromium')).launch()
    page = browser.new_page()
    page.goto(site, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(f"()=>{S}&&document.querySelector('#satnav-survey [data-loop]')&&document.querySelector('#satnav-walk-mode')", timeout=120000)
    page.evaluate("()=>{window.__loopEvents=[];document.querySelector('#satnav-compact').addEventListener('satnav:loop',e=>window.__loopEvents.push(e.detail));}")
    state = lambda: page.evaluate(f"""()=>({{api:{S}.isClosedLoop(),pins:{S}.getPins().length,
        control:document.querySelector('#satnav-survey [data-loop]').getAttribute('aria-pressed'),
        message:document.querySelector('#satnav-survey [data-message]').textContent}})""")
    failures, log = [], {}

    def check(name, ok, detail):
        log[name] = {'ok': bool(ok), 'detail': detail}
        if not ok:
            failures.append(name)

    # 1. Direct API on a self-crossing plan.
    page.evaluate(f"()=>{S}.replacePlan({BOWTIE})")
    accepted = page.evaluate(f"()=>{S}.setClosedLoop(true)")
    s = state()
    check('1 setClosedLoop(true) accepted => isClosedLoop() true', accepted is not True or s['api'] is True, {'returned': accepted, **s})

    # 2. Return-to-start on, then replace by a self-crossing route of the same size.
    page.evaluate(f"()=>{S}.setClosedLoop(false)")
    page.evaluate(f"()=>{S}.replacePlan({SQUARE})")
    on = page.evaluate(f"()=>{S}.setClosedLoop(true)") is True and state()['api'] is True
    page.evaluate(f"()=>{S}.replacePlan({BOWTIE})")
    s = state()
    check('2 setting survives an edit while the plan can return to FROM', on and s['api'] is True, s)

    # 3./4. Refused Close perimeter (no FROM), then Undo.
    page.evaluate(f"()=>{S}.setClosedLoop(false)")
    page.evaluate(f"()=>{S}.replacePlan({SQUARE})")
    page.evaluate("()=>document.querySelector('#satnav-remove').click()")  # deletes FROM (selected after replace)
    page.evaluate("()=>{document.querySelector('#satnav-survey').open=true;document.querySelector('#satnav-survey [data-loop]').click();}")
    s = state()
    check('3 control aria-pressed mirrors isClosedLoop()', s['control'] == str(s['api']).lower(), s)
    page.evaluate("()=>{window.__loopEvents.length=0;document.querySelector('#satnav-undo').click();}")
    s = state()
    events = page.evaluate("()=>window.__loopEvents")
    check('4 Undo does not silently enable return-to-start', s['api'] is False, {**s, 'loop_events': events})
    check('4b one satnav:loop per change', len(events) <= 1, events)

    browser.close()
    print('OPUS-2 V9.222 loop authority', generation, json.dumps(log), flush=True)
    if failures:
        print('FAIL', failures, flush=True)
        sys.exit(1)
    print('PASS', flush=True)
