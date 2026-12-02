"""V9.202: actual native secondary geometry and responsive control bounds."""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import expect, sync_playwright
root=Path(__file__).resolve().parent
ready=run_path(str(root/'convergence-browser.py'))['READY']
site=os.environ['UNIFIED_TEST_URL']
out=Path('work/v9202-neon-dock');out.mkdir(parents=True,exist_ok=True)
def check(browser,name,width,height):
    with browser.new_context(viewport={'width':width,'height':height},is_mobile=width<900,has_touch=width<900) as ctx:
        page=ctx.new_page()
        page.goto(site,wait_until='domcontentloaded',timeout=90000)
        page.wait_for_function(ready,timeout=120000)
        toggle=page.locator('#satnav-toggle')
        tray=page.locator('#gridatlas-mobile-tray')
        expect(toggle).to_be_visible(timeout=30000)
        expect(tray).to_be_visible(timeout=30000)
        page.wait_for_function("""() => {const a=document.querySelector('#satnav-toggle').getBoundingClientRect(),b=document.querySelector('#gridatlas-mobile-tray').getBoundingClientRect(),l=document.querySelector('#gridatlas-dash-toggle').getBoundingClientRect();return a.bottom<=b.top+1&&a.right>=innerWidth/2&&b.right>=innerWidth/2&&b.right<=innerWidth&&a.height>=44&&(b.bottom<=l.top+1||b.top>=l.bottom-1||b.right<=l.left||b.left>=l.right)}""",timeout=20000)
        page.evaluate("""() => {const m=window.__GRIDATLAS_V9_MAP__;m.jumpTo({center:[0.1,51.5],zoom:12});const box=document.querySelector('#scada-ui-container input[data-layer-id="ukpn_secondary"]');if(!box.checked)box.click()}""")
        page.wait_for_function("""() => window.__GRIDATLAS_V9_MAP__.getSource('src-ukpn_secondary')?.serialize().data?.features?.length===54558""",timeout=120000)
        page.evaluate("""() => {const m=window.__GRIDATLAS_V9_MAP__;const f=m.getSource('src-ukpn_secondary').serialize().data.features.find(f=>Math.abs(f.geometry.coordinates[0])<0.3&&Math.abs(f.geometry.coordinates[1]-51.5)<0.1);m.jumpTo({center:f.geometry.coordinates,zoom:13})}""")
        hit=page.wait_for_function("""() => {const m=window.__GRIDATLAS_V9_MAP__,c=m.getCanvas(),r=c.getBoundingClientRect();for(const f of m.queryRenderedFeatures({layers:['l-ukpn_secondary']})){const p=m.project(f.geometry.coordinates),x=p.x+r.left,y=p.y+r.top;if(document.elementFromPoint(x,y)!==c)continue;if(m.queryRenderedFeatures(p,{layers:['l-ukpn_secondary']})[0]?.properties?.name!==f.properties.name)continue;return {x,y,site:f.properties.name}}return false}""",timeout=60000).json_value()
        page.mouse.click(hit['x'],hit['y'])
        card=page.locator('[data-ukpn-detail][data-site]')
        expect(card).to_have_attribute('data-site',hit['site'],timeout=20000)
        card.get_by_role('button',name='Ventus Grid Engine',exact=True).click()
        page.wait_for_function("""() => {const e=window.__GRIDATLAS_NEON_LINKS__,m=window.__GRIDATLAS_V9_MAP__,lines=m.getSource('gridatlas-neon-links')?.serialize().data?.features,nodes=m.getSource('gridatlas-neon-nodes')?.serialize().data?.features;return e.last_selection?.direction==='from-secondary'&&lines?.length>0&&nodes?.length===lines.length&&m.getLayer('l-neon-core')&&m.getLayoutProperty('l-neon-core','visibility')!=='none'}""",timeout=90000)
        geometry=page.evaluate("""() => {const m=window.__GRIDATLAS_V9_MAP__,e=window.__GRIDATLAS_NEON_LINKS__,lines=m.getSource('gridatlas-neon-links').serialize().data.features,nodes=m.getSource('gridatlas-neon-nodes').serialize().data.features;return {name:e.last_selection.name,lines,nodes}}""")
        assert geometry['name']==hit['site']
        assert 1<=len(geometry['lines'])<=5
        assert all(f['geometry']['type']=='LineString' and len(f['geometry']['coordinates'])==2 and f['properties']['km']>0 for f in geometry['lines'])
        assert all(int(n['properties']['label'].split(' · ')[-1].split()[0])>=33 for n in geometry['nodes'])
        page.screenshot(path=str(out/f'{name}-{width}x{height}.png'))
        page.evaluate("window._closePopupKeepShape?.()")
        page.wait_for_function("""() => !window.__GRIDATLAS_NEON_LINKS__.links_drawn""",timeout=15000)
        print(f'{name} {width}x{height}: native secondary neon geometry and lower-right dock PASS',flush=True)
if __name__=='__main__':
    with sync_playwright() as p:
        for name in os.environ.get('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts={'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name=='chromium' else {}
            b=getattr(p,name).launch(**opts)
            try:
                for w,h in [(393,852),(852,393),(1440,900)]:check(b,name,w,h)
            finally:b.close()
