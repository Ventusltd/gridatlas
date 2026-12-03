"""ORIENT-14: real numbered GridAtlas composition; only the GPS boundary is simulated."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
helpers=run_path(str(Path(__file__).with_name('compact-browser.py')))
gps=helpers['GPS_SPY']
map_canvas_tap=helpers['map_canvas_tap']
surface_distance=helpers['surface_distance']
site='http://127.0.0.1:8873/atlas/v/202612031235/'
with sync_playwright() as p:
    engine=os.environ['ORIENT_BROWSER']
    browser=getattr(p,engine).launch()
    for width,height,mobile in [(390,844,True),(844,390,True),(1280,800,False)]:
      with browser.new_context(viewport={'width':width,'height':height},is_mobile=mobile,has_touch=True) as ctx:
        ctx.add_init_script(gps)
        page=ctx.new_page()
        page.goto(site,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function("""() => document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat') && document.querySelector('#satnav-walk-mode')""",timeout=120000)
        panel=page.locator('#satnav-compact')
        if not panel.is_visible():
            page.locator('#satnav-toggle').tap()
        expect(panel).to_be_visible()
        page.evaluate("window.__GRIDATLAS_V9_MAP__.jumpTo({center: [-1.5, 51.5], zoom: 16})")
        page.locator('#satnav-to').tap()
        tap=map_canvas_tap(page)
        actual=page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()[1]")
        assert surface_distance(tap['coordinates'],actual)<2,(tap,actual)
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
        # No directional bearing within GPS uncertainty; do not imply arrival.
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.64999],4)")
        expect(guidance).to_contain_text('straight to destination')
        expect(guidance).not_to_contain_text('° true')
        page.wait_for_timeout(20)
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.551],4)")
        expect(guidance).to_contain_text('° true')
        # Deterministically emulate document suspension and resume, not physical OS suspension.
        page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'))")
        expect(guidance).to_contain_text('Guidance suspended')
        expect(guidance).not_to_contain_text('° true')
        page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'))")
        expect(guidance).to_contain_text('Waiting for a fresh GPS fix')
        page.wait_for_timeout(20)
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.552],4)")
        expect(guidance).to_contain_text('° true')
        # Panel collapse/reopen must not change destination or acquire a second GPS watch.
        for _ in range(3):
            page.locator('#satnav-toggle').tap()
            expect(panel).to_be_hidden()
            assert page.evaluate(endpoint)==initial
            page.locator('#satnav-toggle').tap()
            expect(panel).to_be_visible()
        expect(page.get_by_role('combobox',name='Guidance mode')).to_be_visible()
        expect(guidance).to_have_attribute('role','status')
        expect(page.get_by_role('button',name='Stop guidance')).to_be_visible()
        assert mode.bounding_box()['height']>=44
        assert page.evaluate('window.__lineGpsTest.records.starts')==[1]
        page.wait_for_timeout(11000)
        expect(guidance).to_contain_text('Waiting for a fresh GPS fix')
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.552],4)")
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
        print(f'PASS {engine} {width}x{height}: composed three-mode UI, shared plan, unavailable states, one GPS watch and stop')
    browser.close()
