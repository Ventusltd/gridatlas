"""ORIENT-14: real numbered GridAtlas composition; only the GPS boundary is simulated."""
import os
import json
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
helpers=run_path(str(Path(__file__).with_name('compact-browser.py')))
gps=helpers['GPS_SPY']
map_canvas_tap=helpers['map_canvas_tap']
surface_distance=helpers['surface_distance']
site='http://127.0.0.1:8873/atlas/v/202612031346/'
with sync_playwright() as p:
    engine=os.environ['ORIENT_BROWSER']
    browser=getattr(p,engine).launch()
    for width,height,mobile in [(390,844,True),(844,390,True),(1280,800,False),(1366,768,False),(1920,1080,False)]:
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
        panel_width=panel.bounding_box()['width']
        if width==844: assert panel_width<=174,panel_width
        if width==1920: assert 280<=panel_width<=290,panel_width
        animation=lambda: mode.evaluate("(el)=>getComputedStyle(el).animationName")
        assert animation()=='orient16-walking',animation()
        mode.select_option('driving')
        assert animation()=='orient16-driving',animation()
        mode.select_option('direct')
        assert animation()=='orient16-manual',animation()
        page.emulate_media(reduced_motion='reduce')
        assert animation()=='none',animation()
        page.emulate_media(reduced_motion='no-preference')
        mode.select_option('walking')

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
        # Real pointer and keyboard acceptance, not synthetic MapLibre events.
        api="document.querySelector('#satnav-compact').satnavSurvey"
        map_js="window.__GRIDATLAS_V9_MAP__"
        layer_state="""() => [...document.querySelectorAll('#scada-ui-container input[data-layer-id]')].map(x=>[x.dataset.layerId,x.checked]).sort()"""
        saved_layers=page.evaluate(layer_state)
        toggle=page.locator('#satnav-toggle')
        toggle.focus()
        toggle.press('Enter')
        expect(panel).to_be_hidden()
        expect(toggle).to_have_attribute('aria-expanded','false')
        assert page.evaluate(endpoint)==initial
        layers=page.locator('#gridatlas-dash-toggle')
        dash_state="""()=>({full:!!(document.fullscreenElement||document.webkitFullscreenElement||document.body.classList.contains('fs-active')||document.getElementById('map-container')?.classList.contains('is-fullscreen')),curtain:document.getElementById('fs-curtain')?.classList.contains('curtain-open'),collapsed:window.__GRIDATLAS_DASH__?.collapsed})"""
        before=page.evaluate(dash_state)
        state_key='curtain' if before['full'] else 'collapsed'
        assert isinstance(before[state_key],bool),before
        layers.click()
        page.wait_for_function("(arg)=>("+dash_state+")()[arg.key]!==arg.value",arg={'key':state_key,'value':before[state_key]})
        layers.click()
        page.wait_for_function("(arg)=>("+dash_state+")()[arg.key]===arg.value",arg={'key':state_key,'value':before[state_key]})
        assert page.evaluate(layer_state)==saved_layers
        # Reopen by keyboard; location is the existing sole camera controller.
        toggle.focus()
        toggle.press('Enter')
        expect(panel).to_be_visible()
        expect(toggle).to_have_attribute('aria-expanded','true')
        location=page.locator('#satnav-location')
        location.click()
        page.wait_for_timeout(30)
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.553],4)")
        page.wait_for_function("()=>"+api+".isFollowing()")
        zoom=page.evaluate(map_js+".getZoom()")
        toggle.click()
        expect(panel).to_be_hidden()
        # Choose a completely exposed horizontal segment of the map canvas.
        segment=page.wait_for_function("""()=>{const m=window.__GRIDATLAS_V9_MAP__;if(m.isMoving())return null;const c=m.getCanvas(),r=c.getBoundingClientRect();
          for(const fy of [.72,.62,.52,.42])for(const fx of [.24,.44,.64]){
            const x=Math.round(r.left+r.width*fx),y=Math.round(r.top+r.height*fy);
            if([0,15,30,45,60].every(d=>document.elementFromPoint(x+d,y)===c))return {x,y};}
          return null;}""",timeout=15000).json_value()
        page.mouse.move(segment['x'],segment['y'])
        page.mouse.down()
        page.mouse.move(segment['x']+60,segment['y'],steps=12)
        page.mouse.up()
        page.wait_for_function("()=>!"+api+".isFollowing() && !"+map_js+".isMoving()",timeout=15000)
        paused=page.evaluate(map_js+".getCenter().toArray()")
        page.wait_for_timeout(30)
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.554],4)")
        assert surface_distance(paused,page.evaluate(map_js+".getCenter().toArray()"))<2
        assert abs(page.evaluate(map_js+".getZoom()")-zoom)<0.01
        toggle.click()
        expect(location).to_contain_text('Resume follow')
        location.click()
        page.wait_for_function("()=>"+api+".isFollowing()")
        page.wait_for_timeout(30)
        page.evaluate("window.__lineGpsTest.emit([-0.4,51.555],4)")
        page.wait_for_function("()=>Math.abs("+map_js+".getCenter().lat-51.555)<0.00001")
        assert abs(page.evaluate(map_js+".getZoom()")-zoom)<0.01
        assert page.evaluate(endpoint)==initial
        assert page.evaluate(layer_state)==saved_layers
        assert page.evaluate('window.__lineGpsTest.records.starts')==[1]
        # Measure actual unobstructed hit area, not only canvas CSS dimensions.
        toggle.click()
        expect(panel).to_be_hidden()
        usable=page.evaluate("""()=>{const c=window.__GRIDATLAS_V9_MAP__.getCanvas();let hit=0,total=0;
          for(let y=10;y<innerHeight;y+=20)for(let x=10;x<innerWidth;x+=20){total++;if(document.elementFromPoint(x,y)===c)hit++;}
          return {hit,total,ratio:hit/total};}""")
        print('ORIENT16_INTERACTION',json.dumps({'engine':engine,'width':width,'height':height,'map_hit_area':usable,'zoom':zoom,'destination_preserved':True,'follow_resumed':True}),flush=True)
        assert usable['ratio']>0.5,usable
        toggle.click()
        expect(panel).to_be_visible()
        page.locator('#satnav-walk-stop').tap()
        assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[1]}
        assert page.evaluate(endpoint)==initial
        print(f'PASS {engine} {width}x{height}: composed three-mode UI, shared plan, unavailable states, one GPS watch and stop')
    browser.close()
