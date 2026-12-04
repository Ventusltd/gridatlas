"""Numbered composed application acceptance: simulated acquisition, not device evidence."""
import os
import subprocess
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect,sync_playwright
gps=run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
start=[-.12,51.5]
target=[-.12,51.501]
# V9.216 diagnostic harness retained; default now tests numbered V9.217.
generation=os.environ.get('ORIENT_GENERATION','202612040240')
if generation=='202612040240':
    subprocess.run(['node','tools/proofs/202612040240-orient17a.proof.mjs'],check=True)
site=f'http://127.0.0.1:8873/atlas/v/{generation}/'
with sync_playwright() as p:
    browser=getattr(p,os.environ['ORIENT_BROWSER']).launch()
    for width,height in [(390,844),(844,390),(1366,768),(1920,1080)]:
        with browser.new_context(viewport={'width':width,'height':height},has_touch=True) as ctx:
            ctx.add_init_script(gps)
            ctx.add_init_script("""Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});""")
            page=ctx.new_page()
            page.goto(site,wait_until='domcontentloaded',timeout=90000)
            page.wait_for_function("()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-mode')&&document.querySelector('#field-compass-toggle')",timeout=120000)
            if not page.locator('#satnav-compact').is_visible(): page.locator('#satnav-toggle').tap()
            page.evaluate("pts=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)",[start,target])
            mode=page.locator('#satnav-walk-mode')
            button=page.locator('#satnav-walk-start')
            for val in ('walking','driving','mapped'):
                mode.select_option(val)
                expect(button).to_be_disabled()
            mode.select_option('direct')
            button.tap()
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            card=page.locator('#orient17a-direction')
            arrow=page.locator('#orient17a-arrow')
            expect(card).to_be_visible()
            expect(card).to_contain_text('Direction uncertain')
            expect(card).to_contain_text('straight line')
            expect(arrow).to_be_hidden()
            page.locator('#field-compass-toggle').tap()
            expect(page.locator('#field-compass-toggle')).to_have_attribute('aria-pressed','true')
            page.wait_for_timeout(100)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            # Capture the original event and synchronously observe the application.
            # The independent reference evaluation uses the same input but does not
            # mutate the application's clock, filter, or acquisition state.
            diagnostic = page.evaluate("""async()=>{
              const root=new URL('../../../',location.href);
              const {eligibleObservation,createReference}=await import(new URL('tools/satnav/orientation/orient17a-v9212-heading.mjs',root));
              const {geometry,relativeGuidance}=await import(new URL('tools/satnav/orientation/orient17a-v9212-navigation.mjs',root));
              const panel=document.querySelector('#satnav-compact');
              const e=new Event('deviceorientation');
              Object.defineProperties(e,{webkitCompassHeading:{value:90},webkitCompassAccuracy:{value:3},beta:{value:0},gamma:{value:0}});
              const before=Date.now(),origin=performance.timeOrigin,stamp=e.timeStamp;
              const frame=window.screen.orientation?.angle??window.orientation??0;
              window.dispatchEvent(e);
              const after=Date.now(),epoch=stamp>1e12?stamp:origin+stamp;
              const fix=panel.satnavSurvey.getFix(),target=panel.satnavOrientationTarget;
              const observation=eligibleObservation(e,frame,Math.floor(epoch));
              const reference=createReference().resolve(observation,fix,after);
              const metrics=geometry(fix,target,after);
              return {before,after,origin,stamp,epoch,frame,clockDeltaMs:epoch-before,
                fix,target,observation,reference,metrics,independentGuide:relativeGuidance(metrics,reference,after),
                app:{reading:document.querySelector('#field-compass-reading').textContent,
                  reason:document.querySelector('#orient17a-reason').textContent,
                  arrowHidden:document.querySelector('#orient17a-arrow').hasAttribute('hidden'),
                  cardHidden:document.querySelector('#orient17a-direction').hidden,
                  visibility:document.visibilityState,secureContext:window.isSecureContext}};
            }""")
            print('ORIENT17A first acquisition diagnostic:',diagnostic,flush=True)
            expect(arrow).to_be_visible()
            assert not diagnostic['app']['arrowHidden'], diagnostic
            # Empty events must not erase a valid reading or refresh its age.
            for _ in range(3):
                page.evaluate("()=>window.dispatchEvent(new Event('deviceorientation'))")
                expect(arrow).to_be_visible()
                page.wait_for_timeout(100)
            page.wait_for_timeout(2850)
            page.evaluate("()=>window.dispatchEvent(new Event('deviceorientation'))")
            expect(arrow).to_be_hidden()
            def emit_heading(heading, accuracy=3, beta=0):
                page.evaluate("""args=>{const e=new Event('deviceorientation');Object.defineProperties(e,{webkitCompassHeading:{value:args[0]},webkitCompassAccuracy:{value:args[1]},beta:{value:args[2]},gamma:{value:0}});window.dispatchEvent(e);}""",[heading,accuracy,beta])
            for heading in (0,45,90,135,180,225,270,315):
                page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
                page.wait_for_timeout(30)
                emit_heading(heading,0)
                expect(arrow).to_be_hidden()
                page.wait_for_timeout(30)
                emit_heading(heading)
                expect(arrow).to_be_visible()
                actual=page.evaluate("""()=>Number(document.querySelector('#orient17a-arrow').style.transform.match(/rotate\(([-.\d]+)deg\)/)[1])""")
                assert abs((actual+heading+180)%360-180)<5,(heading,actual)
            page.wait_for_timeout(30)
            emit_heading(0,3,100)
            expect(arrow).to_be_hidden()
            page.wait_for_timeout(30)
            emit_heading(0)
            expect(arrow).to_be_visible()
            # Map rotation is not handset rotation. Measure sensor age across
            # the real MapLibre operation: a slow CI frame may legitimately
            # exceed the existing 3 s compass or 10 s GPS validity window.
            # First compare synchronous states; then require the same bearing
            # with fresh observations while the map remains rotated.
            rotation = page.evaluate("""p=>{
              const panel=document.querySelector('#satnav-compact'),map=panel.satnavSurvey.getMap();
              const arrow=document.querySelector('#orient17a-arrow');
              const snapshot=()=>({now:Date.now(),fix:panel.satnavSurvey.getFix(),
                target:panel.satnavOrientationTarget,
                frame:window.screen.orientation?.angle??window.orientation??0,
                bearing:map.getBearing(),hidden:arrow.hasAttribute('hidden'),
                transform:arrow.style.transform,
                reading:document.querySelector('#field-compass-reading').textContent,
                reason:document.querySelector('#orient17a-reason').textContent});
              function sample(){
                const e=new Event('deviceorientation');
                Object.defineProperties(e,{webkitCompassHeading:{value:0},
                  webkitCompassAccuracy:{value:3},beta:{value:0},gamma:{value:0}});
                const stamp=Math.floor(e.timeStamp>1e12?e.timeStamp:performance.timeOrigin+e.timeStamp);
                window.dispatchEvent(e);return stamp;
              }
              window.__lineGpsTest.emit(p,3);
              const stamp=sample(),before=snapshot();
              map.jumpTo({bearing:90});
              window.dispatchEvent(new Event('deviceorientation'));
              const after=snapshot();
              return {stamp,before,after,elapsed:after.now-before.now};
            }""",start)
            print('ORIENT17A map rotation diagnostic:',rotation,flush=True)
            a,b=rotation['before'],rotation['after']
            assert not a['hidden'],rotation
            assert abs((b['bearing']-90+180)%360-180)<.01,rotation
            assert a['frame']==b['frame'],rotation
            assert a['fix'] is not None and a['target'] is not None,rotation
            gps_fresh=0<=b['now']-a['fix']['timestampMs']<=10000
            heading_fresh=0<=b['now']-rotation['stamp']<=3000
            if gps_fresh:
                # A fresh GPS fix must not disappear because the map rotates.
                assert b['fix']==a['fix'] and b['target']==a['target'],rotation
            if gps_fresh and heading_fresh:
                assert not b['hidden'] and a['transform']==b['transform'],rotation
            else:
                assert b['hidden'],rotation
            page.wait_for_timeout(30)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            page.wait_for_timeout(30)
            emit_heading(0)
            expect(arrow).to_be_visible()
            after_deg=page.evaluate("""()=>Number(document.querySelector('#orient17a-arrow').style.transform.match(/rotate\\(([-.\\d]+)deg\\)/)[1])""")
            assert abs(after_deg)<5,(rotation,after_deg)
            assert abs((page.evaluate("()=>document.querySelector('#satnav-compact').satnavSurvey.getMap().getBearing()")-90+180)%360-180)<.01
            # KUIPER-R09: cover the other camera quadrants, with independent
            # destination persistence and a fresh sample on each rotation.
            for bearing in (180,270):
                page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
                page.wait_for_timeout(40)
                emit_heading(0)
                expect(arrow).to_be_visible()
                probe=page.evaluate("""bearing=>{
                    const panel=document.querySelector('#satnav-compact');
                    const map=panel.satnavSurvey.getMap();
                    const arrow=document.querySelector('#orient17a-arrow');
                    const snapshot=()=>({now:Date.now(),fix:panel.satnavSurvey.getFix(),
                        target:structuredClone(panel.satnavOrientationTarget),
                        frame:window.screen.orientation?.angle??window.orientation??0,
                        bearing:map.getBearing(),hidden:arrow.hasAttribute('hidden'),
                        transform:arrow.style.transform});
                    const before=snapshot();
                    map.jumpTo({bearing});
                    window.dispatchEvent(new Event('deviceorientation'));
                    return {before,after:snapshot()};
                }""",bearing)
                a,b=probe['before'],probe['after']
                assert a['target']==target and b['target']==target,probe
                assert a['frame']==b['frame'],probe
                assert abs((b['bearing']-bearing+180)%360-180)<.01,probe
                assert a['fix'] is not None and not a['hidden'],probe
                if 0<=b['now']-a['fix']['timestampMs']<=10000:
                    assert a['fix']==b['fix'],probe
                # A fresh observation pair must restore the same earth-relative
                # direction regardless of CI elapsed time or camera bearing.
                page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
                page.wait_for_timeout(40)
                emit_heading(0)
                expect(arrow).to_be_visible()
                recovered=page.evaluate("""()=>({
                    target:document.querySelector('#satnav-compact').satnavOrientationTarget,
                    bearing:document.querySelector('#satnav-compact').satnavSurvey.getMap().getBearing(),
                    transform:document.querySelector('#orient17a-arrow').style.transform})""")
                assert recovered['target']==target,recovered
                assert abs((recovered['bearing']-bearing+180)%360-180)<.01,recovered
                assert recovered['transform']==a['transform'],(probe,recovered)
                print('KUIPER-R09 camera checkpoint PASS',bearing,probe,flush=True)
            # Expire GPS independently of the compass without altering Date.now,
            # injecting a stale position, or changing the destination.
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            page.wait_for_timeout(40)
            emit_heading(0)
            expect(arrow).to_be_visible()
            initial=page.evaluate("""()=>{const p=document.querySelector('#satnav-compact');
                return {fix:p.satnavSurvey.getFix(),target:structuredClone(p.satnavOrientationTarget),
                    endpoints:structuredClone(p.satnavSurvey.getEndpoints()),pins:structuredClone(p.satnavSurvey.getPins()),
                    starts:[...window.__lineGpsTest.records.starts]};}""")
            assert initial['target']==target and initial['fix'] is not None,initial
            expiry=initial['fix']['timestampMs']+10000
            # Bound the number of real-time samples; stop when GPS has expired.
            for _ in range(15):
                page.wait_for_timeout(800)
                emit_heading(0)
                if page.evaluate("()=>Date.now()")>expiry: break
            assert page.evaluate("()=>Date.now()")>expiry,initial
            expect(arrow).to_be_hidden()
            expect(card).to_contain_text('GPS uncertain')
            # getFix() expires synchronously at 10 s, but the walk cartridge
            # recomputes its transient orientation target on its 1 Hz render
            # (no satnav:fix event fires on expiry). Allow one bounded cycle.
            page.wait_for_function("()=>document.querySelector('#satnav-compact').satnavOrientationTarget==null",timeout=2500)
            expired=page.evaluate("""()=>{const p=document.querySelector('#satnav-compact');
                return {fix:p.satnavSurvey.getFix(),target:structuredClone(p.satnavOrientationTarget),
                    endpoints:structuredClone(p.satnavSurvey.getEndpoints()),pins:structuredClone(p.satnavSurvey.getPins()),
                    starts:[...window.__lineGpsTest.records.starts]};}""")
            assert expired['fix'] is None and expired['target'] is None,expired
            # Orientation target is transient guidance, not the stored selected destination.
            assert expired['endpoints']==initial['endpoints'] and expired['pins']==initial['pins'],expired
            assert initial['endpoints'][1]==target,initial
            assert expired['starts']==initial['starts']==[1],expired
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            page.wait_for_timeout(40)
            emit_heading(0)
            expect(arrow).to_be_visible()
            assert page.evaluate("()=>document.querySelector('#satnav-compact').satnavOrientationTarget")==target
            assert page.evaluate("window.__lineGpsTest.records.starts")==[1]
            assert page.evaluate("()=>document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()")==initial['endpoints']
            assert page.evaluate("()=>document.querySelector('#satnav-compact').satnavSurvey.getPins()")==initial['pins']
            print('KUIPER-R09 GPS expiry and recovery checkpoint PASS',initial,expired,flush=True)
            page.evaluate("()=>document.querySelector('#satnav-compact').satnavSurvey.getMap().jumpTo({bearing:0})")
            page.evaluate("p=>window.__lineGpsTest.emit(p,75)",start)
            expect(arrow).to_be_hidden()
            page.wait_for_timeout(30)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",start)
            emit_heading(0)
            expect(arrow).to_be_visible()
            page.wait_for_timeout(3200)
            expect(arrow).to_be_hidden()
            guide=page.locator('#satnav-walk-guidance')
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",target)
            expect(guide).not_to_contain_text('Near last pin')
            page.wait_for_timeout(1100)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",target)
            expect(guide).not_to_contain_text('Near last pin')
            page.wait_for_timeout(1100)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",target)
            expect(guide).to_contain_text('Near last pin')
            # A visited intermediate pin survives a simulated page visibility suspension.
            mid=[-.12,51.5005]
            page.evaluate("pts=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)",[start,mid,target])
            page.wait_for_timeout(40)
            for i in range(3):
                page.evaluate("p=>window.__lineGpsTest.emit(p,3)",mid)
                if i<2: page.wait_for_timeout(1100)
            expect(guide).to_contain_text('Waypoint 2 of 2')
            page.evaluate("""()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));}""")
            page.evaluate("""()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));}""")
            page.wait_for_timeout(40)
            page.evaluate("p=>window.__lineGpsTest.emit(p,3)",mid)
            expect(guide).to_contain_text('Waypoint 2 of 2')
            assert page.evaluate("window.__lineGpsTest.records.starts")==[1]
            page.locator('#satnav-toggle').tap()
            expect(card).to_be_visible()
            page.locator('#satnav-toggle').tap()
            page.locator('#satnav-walk-stop').tap()
            expect(card).to_be_hidden()
            assert page.evaluate("window.__lineGpsTest.records.stops")==[1]
            page.screenshot(path=f"orient17a-v9216-{os.environ['ORIENT_BROWSER']}-{width}x{height}.png")
            print('Composed acquisition checkpoint PASS',generation,os.environ['ORIENT_BROWSER'],width,height,flush=True)
    browser.close()
