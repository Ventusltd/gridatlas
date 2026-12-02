"""Combined regional/SatNav browser acceptance; uses the existing GPS boundary spy."""
import os
import json
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright

compact = run_path(str(Path(__file__).resolve().parent / 'compact-browser.py'))
SITE = os.environ.get('WALK_TEST_URL', 'http://127.0.0.1:8873/atlas/v/satnav-convergence-ci/')
READY = """() => {
 const s=document.querySelector('#satnav-compact')?.satnavSurvey;
 return s?.getMap()?.getLayer('l-ukpn_secondary') && s.getMap().getLayer('l-11kv')
 && !document.querySelector('#satnav-ukpn').disabled && !document.querySelector('#satnav-osm11').disabled;
}"""
LINE = """() => {
 const m=window.__GRIDATLAS_V9_MAP__, id='gridatlas-satnav-waypoints-line';
 const layer=m?.getLayer(id), order=m?.getStyle().layers.map(l=>l.id) || [];
 const data=m?.getSource('gridatlas-satnav-waypoints')?.serialize().data;
 return !!layer && m.getLayoutProperty(id,'visibility')!=='none'
 && data?.features?.some(f=>f.properties.role==='selected-section')
 && order.indexOf(id)>order.indexOf('l-ukpn_secondary')
 && order.indexOf(id)>order.indexOf('l-11kv');
}"""

def check_asset_actions(page):
    # UKPN OFF evicts its source. Re-enable is asynchronous; await a real
    # point before selecting it. A missing point remains a test failure.
    page.wait_for_function("""() => {
      const m=window.__GRIDATLAS_V9_MAP__, d=window.__GRIDATLAS_UKPN_DATA__;
      return d?.viewportQueries>0 && m.getSource('src-ukpn_secondary')
        ?.serialize().data?.features?.some(f=>f.geometry?.type==='Point');
    }""",timeout=120000)
    # Actual UKPN source and Grid Engine; GPS is the sole simulated sensor.
    page.evaluate("""() => {
      const m=window.__GRIDATLAS_V9_MAP__;
      const first=m.getSource('src-ukpn_secondary').serialize().data.features[0];
      m.jumpTo({center:first.geometry.coordinates,zoom:16.1});
      // Centre can be obscured by the compact SatNav controls on mobile.
      // Move the real point into an exposed canvas area, without hiding UI.
      const c=m.getCanvas(),r=c.getBoundingClientRect(),p=m.project(first.geometry.coordinates);
      const free=[];
      for(const fx of [.8,.7,.9,.6,.5])for(const fy of [.5,.65,.35,.8,.2]){
        const x=r.width*fx,y=r.height*fy;
        if(document.elementFromPoint(r.left+x,r.top+y)===c)free.push({x,y});
      }
      if(!free.length)throw Error('No exposed map canvas for UKPN selection');
      m.panBy([p.x-free[0].x,p.y-free[0].y],{duration:0});
    }""")
    # Do not pre-enable Grid Engine data: the real button must acquire it.
    print('UKPN selection geometry:',page.evaluate("""() => {const m=window.__GRIDATLAS_V9_MAP__,c=m.getCanvas(),r=c.getBoundingClientRect();return {zoom:m.getZoom(),center:m.getCenter().toArray(),canvas:[r.x,r.y,r.width,r.height],visibility:m.getLayoutProperty('l-ukpn_secondary','visibility'),source:m.getSource('src-ukpn_secondary').serialize().data.features.length};}"""),flush=True)
    hit=page.wait_for_function("""() => {
      const m=window.__GRIDATLAS_V9_MAP__,c=m.getCanvas(),r=c.getBoundingClientRect();
      if(m.isMoving())return false;
      for(const f of m.queryRenderedFeatures({layers:['l-ukpn_secondary']})){
        const p=m.project(f.geometry.coordinates),x=r.left+p.x,y=r.top+p.y;
        if(x<8||y<8||x>innerWidth-8||y>innerHeight-8||document.elementFromPoint(x,y)!==c)continue;
        if(m.queryRenderedFeatures(p,{layers:['l-ukpn_secondary']})[0]?.properties?.name!==f.properties.name)continue;
        return {x,y,site:f.properties.name,origin:f.geometry.coordinates};
      }
      return false;
    }""",timeout=60000).json_value()
    # Verify the rendered feature is an actual native source row before
    # opening its card; subsequent movement may evict that viewport.
    assert page.evaluate("""hit=>{
      const m=window.__GRIDATLAS_V9_MAP__;
      return m.getSource('src-ukpn_secondary').serialize().data.features
        .some(f=>String(f.id)===hit.site &&
          JSON.stringify(f.geometry.coordinates)===JSON.stringify(hit.origin));
    }""",hit)
    page.mouse.click(hit['x'],hit['y'])
    card=page.locator('[data-ukpn-detail][data-site]')
    expect(card).to_have_attribute('data-site',hit['site'],timeout=15000)
    actions=card.locator('[data-satnav-asset-actions]')
    engine=actions.get_by_role('button',name='Ventus Grid Engine',exact=True)
    expect(engine).to_be_visible(timeout=15000)
    engine.click()
    picks=actions.get_by_role('button',name='Use this destination',exact=True)
    expect(picks.first).to_be_visible(timeout=90000)
    target=page.evaluate("""origin => {
      const e=window.__GRIDATLAS_NEON_LINKS__;
      const distance=typeof e.measure?.distanceKm==='function' ? (...args)=>e.measure.distanceKm(...args) : (...args)=>globalThis.VentusGridCompute.distanceKm(...args);
      return e.substations.filter(n=>n.at?.length===2 && n.at.every(Number.isFinite) && n.kv?.some?.(v=>Number.isFinite(v)&&v>=33))
        .map(n=>({name:String(n.name||'Unnamed mapped substation'),at:n.at,km:distance(...origin,...n.at)}))
        .filter(n=>Number.isFinite(n.km)&&n.km>0).sort((a,b)=>a.km-b.km||a.name.localeCompare(b.name))[0];
    }""",hit['origin'])
    assert target and target['km']>0
    expect(picks.first.locator('..')).to_contain_text(target['name'])
    get_plan="document.querySelector('#satnav-compact').satnavSurvey.getEndpoints()"
    previous=page.evaluate(get_plan)
    # Real destination; simulated pedestrian position approximately 111 m away.
    near=[target['at'][0],target['at'][1]+.001]
    page.evaluate("at=>window.__lineGpsTest.emit(at,75)",near)
    picks.first.click()
    assert page.evaluate(get_plan)==previous
    assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[]}
    page.evaluate("at=>window.__lineGpsTest.emit(at,4)",near)
    picks.first.click()
    page.wait_for_function("""at=>JSON.stringify(document.querySelector('#satnav-compact').satnavSurvey.getEndpoints())===JSON.stringify(at)""",
                           arg=[near,target['at']],timeout=15000)
    page.wait_for_function(LINE,timeout=15000)
    assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[]}
    assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
    actions.get_by_role('button',name='Vicinity',exact=True).click()
    vicinity=page.get_by_role('group',name='Selected vicinity asset')
    expect(vicinity).to_contain_text('UKPN secondary',timeout=60000)
    expect(vicinity).to_contain_text(hit['site'])
    assert page.evaluate(get_plan)==[near,target['at']]
    assert page.evaluate('window.__lineGpsTest.records')=={'starts':[1],'stops':[]}
    page.wait_for_function(LINE,timeout=15000)
    print('Real UKPN card, Grid Engine destination transfer and secondary Vicinity: PASS',flush=True)


def walk_diagnostic(page, engine, viewport):
    return {"engine":engine,"viewport":viewport,"state":page.evaluate("""() => {
      const ids=['satnav-compact','satnav-toggle','satnav-walk-start','satnav-walk-stop','satnav-infrastructure'];
      const elements=Object.fromEntries(ids.map(id=>{const e=document.getElementById(id);
        return [id,e?{hidden:e.hidden,display:getComputedStyle(e).display,rect:e.getBoundingClientRect().toJSON(),
          expanded:e.getAttribute('aria-expanded'),disabled:!!e.disabled}:null]}));
      const s=document.querySelector('#satnav-compact')?.satnavSurvey;
      return {elements,endpoints:s?.getEndpoints(),tracking:s?.isTracking(),gps:window.__lineGpsTest?.records};
    }""")}

def open_walk_panel(page):
    panel=page.locator('#satnav-compact')
    toggle=page.locator('#satnav-toggle')
    if not panel.is_visible():
        expect(toggle).to_be_visible()
        toggle.click()
    expect(panel).to_be_visible()
    expect(toggle).to_have_attribute('aria-expanded','true')

def check(browser, engine, viewport):
    with browser.new_context(viewport=viewport, is_mobile=True, has_touch=True) as ctx:
        ctx.add_init_script(compact['GPS_SPY'])
        page=ctx.new_page()
        page.goto(SITE,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function(READY,timeout=120000)
        page.evaluate("""() => {
          const s=document.querySelector('#satnav-compact').satnavSurvey;
          // Same pinned real UKPN coverage exercised by g203-viewport-browser.py.
          s.getMap().jumpTo({center:[0.1,51.5],zoom:13});
          s.replacePlan([[0.1,51.5],[0.1,51.505]]);
        }""")
        print('Before opening walking controls:',json.dumps(walk_diagnostic(page,engine,viewport)),flush=True)
        open_walk_panel(page)
        page.locator('#satnav-walk-mode').select_option('direct')
        start=page.locator('#satnav-walk-start')
        expect(start).to_be_visible()
        expect(start).to_be_enabled()
        print('Before Start Walk:',json.dumps(walk_diagnostic(page,engine,viewport)),flush=True)
        start.tap()
        page.evaluate("window.__lineGpsTest.emit([0.1,51.5005],4)")
        guidance=page.locator('#satnav-walk-guidance')
        expect(guidance).to_contain_text('Direct to pin',timeout=15000)
        page.wait_for_function(LINE,timeout=15000)
        before=guidance.inner_text()
        # GPS may have followed at street zoom. Establish the known real
        # acquisition viewport while retaining the active walk and line.
        page.evaluate("()=>window.__GRIDATLAS_V9_MAP__.jumpTo({center:[0.1,51.5],zoom:13})")
        page.locator('#satnav-infrastructure summary').tap()
        for key, native in [('ukpn','ukpn_secondary'),('osm11','11kv')]:
            control=page.locator('#satnav-'+key)
            checkbox=page.locator('#scada-ui-container input[data-layer-id="'+native+'"]')
            if checkbox.is_checked():
                control.tap()
            control.tap()
            expect(control).to_have_attribute('aria-pressed','true')
            assert checkbox.is_checked()
            print('Awaiting native layer:',native,page.evaluate("""() => {
              const m=window.__GRIDATLAS_V9_MAP__;
              return {center:m.getCenter().toArray(),zoom:m.getZoom(),
                ukpn:window.__GRIDATLAS_UKPN_DATA__};
            }"""),flush=True)
            page.wait_for_function("""id => window.__GRIDATLAS_V9_MAP__.getSource('src-'+id)
                ?.serialize().data?.features?.length>0""",arg=native,timeout=120000)
            page.wait_for_function(LINE,timeout=15000)
            assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[]}
            assert page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.isTracking()")
            page.evaluate("window.__lineGpsTest.emit([0.1,51.501],4)")
            expect(guidance).to_contain_text('Direct to pin')
        expect(guidance).not_to_have_text(before)
        for key,native in [('osm11','11kv'),('ukpn','ukpn_secondary')]:
            page.locator('#satnav-'+key).tap()
            assert not page.locator('#scada-ui-container input[data-layer-id="'+native+'"]').is_checked()
            page.wait_for_function(LINE,timeout=15000)
        # Confirm eviction before requesting a fresh viewport; no stale
        # feature can satisfy the subsequent real-asset selection.
        page.wait_for_function("""()=>window.__GRIDATLAS_V9_MAP__
          .getSource('src-ukpn_secondary').serialize().data.features.length===0""",timeout=30000)
        page.evaluate("()=>window.__GRIDATLAS_V9_MAP__.jumpTo({center:[0.1,51.5],zoom:13})")
        page.locator('#satnav-ukpn').tap()
        expect(page.locator('#satnav-ukpn')).to_have_attribute('aria-pressed','true')
        page.locator('#satnav-infrastructure summary').tap()
        check_asset_actions(page)
        open_walk_panel(page)
        stop=page.locator('#satnav-walk-stop')
        expect(stop).to_be_visible()
        stop.tap()
        assert page.evaluate('window.__lineGpsTest.records') == {'starts':[1],'stops':[1]}
        print(f'{engine} {viewport}: combined candidate, native layer hydration, protected direct line and one GPS watch PASS',flush=True)

if __name__=='__main__':
    failures=[]
    with sync_playwright() as p:
        for name in os.environ.get('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            options={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            browser=getattr(p,name).launch(**options)
            try:
                for viewport in [{'width':393,'height':852},{'width':852,'height':393}]:
                    try:
                        check(browser,name,viewport)
                    except Exception as exc:
                        failures.append((name,viewport,str(exc)))
                        import traceback
                        traceback.print_exc()
                        print('FAIL',failures[-1],flush=True)
            finally:
                browser.close()
    assert not failures, failures
