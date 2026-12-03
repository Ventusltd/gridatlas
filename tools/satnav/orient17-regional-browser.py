"""ORIENT-17.2 composed browser fixture, explicitly synthetic transport, not actual routing."""
import os, json
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
gps=run_path(str(Path(__file__).with_name('compact-browser.py')))['GPS_SPY']
site='http://127.0.0.1:8873/atlas/v/202612031704/'
graph='a'*64
start=[-.12,51.5]
target=[-.119,51.501]
def encode(points):
    prev=[0,0];out=[]
    for x,y in points:
        nxt=[round(y*1e6),round(x*1e6)]
        for d in (nxt[0]-prev[0],nxt[1]-prev[1]):
            n=-2*d-1 if d<0 else 2*d
            while n>=32:
                out.append(chr((n%32+32)+63));n//=32
            out.append(chr(n+63))
        prev=nxt
    return ''.join(out)
with sync_playwright() as p:
    browser=getattr(p,os.environ['ORIENT_BROWSER']).launch()
    for width,height in [(390,844),(1366,768)]:
        for configured in (False,True):
            with browser.new_context(viewport={'width':width,'height':height},has_touch=True) as ctx:
                ctx.add_init_script(gps)
                calls=[]
                if configured:
                    ctx.route('**/tools/satnav/regional/regional-config.mjs',lambda route:route.fulfill(content_type='text/javascript',body="export const regionalConfig={endpoint:'/satnav-routing/route',graphRevision:'"+graph+"'};"))
                def route_fixture(route):
                    payload=route.request.post_data_json
                    calls.append(payload)
                    a,b=[[v['lon'],v['lat']] for v in payload['locations']]
                    route.fulfill(content_type='application/json',headers={'X-GridAtlas-Graph-Revision':graph},body=json.dumps({'trip':{'status':0,'summary':{'length':.15},'legs':[{'shape':encode([a,b]),'maneuvers':[]}]}}))
                ctx.route('**/satnav-routing/route',route_fixture)
                page=ctx.new_page()
                page.goto(site,wait_until='domcontentloaded',timeout=90000)
                page.wait_for_function("()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-mode')",timeout=120000)
                panel=page.locator('#satnav-compact')
                if not panel.is_visible(): page.locator('#satnav-toggle').tap()
                page.evaluate("pts=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(pts)",[start,target])
                endpoint="document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()"
                initial=page.evaluate(endpoint)
                mode=page.locator('#satnav-walk-mode')
                button=page.locator('#satnav-walk-start')
                guide=page.locator('#satnav-walk-guidance')
                if not configured:
                    expect(button).to_be_disabled()
                    expect(guide).to_contain_text('no verified regional service')
                    assert not calls
                else:
                    expect(button).to_be_enabled()
                    button.tap()
                    page.evaluate("p=>window.__lineGpsTest.emit(p,4)",start)
                    expect(guide).to_contain_text('remaining',timeout=12000)
                    assert calls[-1]['costing']=='pedestrian'
                    assert page.evaluate(endpoint)==initial
                    mode.select_option('driving')
                    expect(button).to_be_enabled()
                    page.locator('#satnav-route-objective').select_option('fastest')
                    button.tap()
                    page.evaluate("p=>window.__lineGpsTest.emit(p,4)",start)
                    expect(guide).to_contain_text('remaining',timeout=12000)
                    assert calls[-1]['costing']=='auto'
                    assert page.evaluate(endpoint)==initial
                    assert page.evaluate('window.__lineGpsTest.records.starts')==[1]
                    page.locator('#satnav-walk-stop').tap()
                    assert page.evaluate('window.__lineGpsTest.records.stops')==[1]
                    assert page.evaluate(endpoint)==initial
                print('ORIENT17_SYNTHETIC_BROWSER_PASS',os.environ['ORIENT_BROWSER'],width,height,configured,flush=True)
    browser.close()
