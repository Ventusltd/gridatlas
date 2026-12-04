"""ORIENT-14: real numbered GridAtlas composition; only the GPS boundary is simulated."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
gps=run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
site='http://127.0.0.1:8873/atlas/v/202612030153/'
with sync_playwright() as p:
    engine=os.environ['ORIENT_BROWSER']
    browser=getattr(p,engine).launch()
    with browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True) as ctx:
        ctx.add_init_script(gps)
        page=ctx.new_page()
        page.goto(site,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function("""() => document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat') && document.querySelector('#satnav-walk-mode')""",timeout=120000)
        panel=page.locator('#satnav-compact')
        if not panel.is_visible():
            page.locator('#satnav-toggle').tap()
        expect(panel).to_be_visible()
        page.evaluate("""() => document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[-0.4,51.55],[-0.4,51.65]])""")
        endpoint="document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()"
        initial=page.evaluate(endpoint)
        assert initial==[[-0.4,51.55],[-0.4,51.65]],initial
        mode=page.locator('#satnav-walk-mode')
        objective=page.locator('#satnav-route-objective')
        start=page.locator('#satnav-walk-start')
        guidance=page.locator('#satnav-walk-guidance')
        expect(mode).to_have_value('walking')
        expect(start).to_be_disabled()
        expect(guidance).to_contain_text('Shortest walking route unavailable')
        assert page.evaluate('window.__lineGpsTest.records.starts')==[]
        mode.select_option('driving')
        expect(objective).to_be_visible()
        expect(start).to_be_disabled()
        expect(guidance).to_contain_text('Shortest driving route unavailable')
        objective.select_option('fastest')
        expect(guidance).to_contain_text('Estimated fastest route unavailable')
        assert page.evaluate(endpoint)==initial
        mode.select_option('direct')
        expect(start).to_be_enabled()
        start.tap()
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.551],4)")
        expect(guidance).to_contain_text('straight-line guidance')
        expect(guidance).to_contain_text('straight to destination')
        assert page.evaluate('window.__lineGpsTest.records.starts')==[1]
        for k in range(10):
            mode.select_option('walking' if k%2==0 else 'driving')
            expect(start).to_be_disabled()
            assert page.evaluate(endpoint)==initial
            assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[]}
        mode.select_option('direct')
        start.tap()
        assert page.evaluate('window.__lineGpsTest.records.starts')==[1]
        page.locator('#satnav-walk-stop').tap()
        assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[1]}
        assert page.evaluate(endpoint)==initial
        print(f'PASS {engine}: composed three-mode UI, shared plan, unavailable states, one GPS watch and stop')
    browser.close()
