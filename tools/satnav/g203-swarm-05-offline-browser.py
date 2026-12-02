"""G203-SWARM-05: exact composed route, real service worker and CacheStorage.
Run with the existing candidate HTTP server at 127.0.0.1:8873.
No production deployment; browser emulation is not physical iPhone acceptance.
"""
import os
from pathlib import Path
from runpy import run_path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent
READY = run_path(str(ROOT / 'convergence-browser.py'))['READY']
GPS_SPY = run_path(str(ROOT / 'compact-browser.py'))['GPS_SPY']
ORIGIN = os.getenv('G203_TEST_ORIGIN', 'http://127.0.0.1:8873')
ROUTE = os.environ['G203_CANDIDATE_ROUTE']
assert ROUTE.startswith('/atlas/v/') and ROUTE.rstrip('/').split('/')[-1].isdigit()
URL = ORIGIN.rstrip('/') + ROUTE
PLAN_A = [[0.1, 51.5], [0.101, 51.501], [0.102, 51.502]]
PLAN_B = [[0.2, 51.6], [0.201, 51.601]]
CACHE = 'ventus-satnav-offline-plans-v1'
OTHER = ORIGIN.rstrip('/') + '/atlas/v/202612020205/__saved-field-plan__'

def live(page):
    page.goto(URL, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_function(READY, timeout=120000)
    page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.setPanelOpen(true)")
    area = page.locator('#satnav-field-tools details').filter(
        has=page.locator('summary', has_text='Offline plan'))
    expect(area).to_have_count(1)
    area.evaluate("(e) => e.open = true")
    return area

def pins(page):
    return page.evaluate("document.querySelector('#satnav-compact').satnavSurvey.getPins().map(p=>p.coordinate)")

def put(page, points):
    page.evaluate("p=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan(p)", points)

def no_gps(page):
    assert page.evaluate("window.__lineGpsTest.records.starts.length") == 0
    assert not page.evaluate("document.querySelector('#satnav-compact')?.satnavSurvey.isTracking() ?? false")

def key_present(page):
    return page.evaluate("async ([c,k])=>!!(await caches.match(new URL('__saved-field-plan__',location.href),{cacheName:c}))", [CACHE, OTHER])

def save(area):
    area.get_by_role('button', name='Save plan', exact=True).click()
    expect(area.get_by_role('status')).to_contain_text('Saved. Reopen', timeout=25000)

def run(browser, name):
    with browser.new_context(viewport={'width':393,'height':852}, has_touch=True,
                             service_workers='allow') as ctx:
        ctx.add_init_script(GPS_SPY)
        page = ctx.new_page()
        area = live(page)
        no_gps(page)
        assert not key_present(page)
        put(page, PLAN_A)
        save(area)
        assert key_present(page)
        page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=25000)
        assert page.evaluate("async()=> (await navigator.serviceWorker.getRegistration(location.href)).scope") == URL
        page.evaluate("async ([c,k])=>{const x=await caches.open(c);await x.put(k,new Response('other generation sentinel'))}", [CACHE, OTHER])
        put(page, PLAN_B)
        area.get_by_role('button', name='Use saved plan').click()
        expect(area.get_by_role('status')).to_contain_text('3 pins')
        assert pins(page) == PLAN_A
        no_gps(page)
        put(page, PLAN_B)
        save(area)
        ctx.set_offline(True)
        page.reload(wait_until='domcontentloaded', timeout=30000)
        expect(page.get_by_role('heading', name='Saved field plan')).to_be_visible()
        expect(page.locator('#summary')).to_contain_text('2 pins')
        expect(page.locator('#pin')).to_have_text('Pin 1 of 2')
        page.get_by_role('button', name='Next pin').click()
        expect(page.locator('#pin')).to_have_text('Pin 2 of 2')
        no_gps(page)
        ctx.set_offline(False)
        area = live(page)
        no_gps(page)
        area.get_by_role('button', name='Use saved plan').click()
        expect(area.get_by_role('status')).to_contain_text('2 pins')
        assert pins(page) == PLAN_B
        no_gps(page)
        area.get_by_role('button', name='Forget saved plan').click()
        expect(area.get_by_role('status')).to_contain_text('removed')
        assert not key_present(page)
        assert page.evaluate("async ([c,k])=>await (await caches.match(k,{cacheName:c})).text()", [CACHE, OTHER]) == 'other generation sentinel'
        area.get_by_role('button', name='Use saved plan').click()
        expect(area.get_by_role('status')).to_contain_text('No saved plan')
        ctx.set_offline(True)
        response = page.reload(wait_until='domcontentloaded', timeout=30000)
        assert response is not None and response.status == 503
        expect(page.locator('body')).to_contain_text('no saved field plan')
        no_gps(page)
        print(name, 'PASS: save, explicit restore, replacement, offline viewer, online recovery, generation isolation, forget, offline 503, GPS remains off', flush=True)
    with browser.new_context(viewport={'width':393,'height':852}) as ctx:
        ctx.add_init_script(GPS_SPY)
        ctx.add_init_script("""Object.defineProperty(CacheStorage.prototype,'open',{
          configurable:true,value:async()=>{throw new Error('Storage denied by test');}})""")
        page = ctx.new_page()
        area = live(page)
        put(page, PLAN_A)
        area.get_by_role('button', name='Save plan', exact=True).click()
        expect(area.get_by_role('status')).to_contain_text('Storage denied by test', timeout=25000)
        expect(area.get_by_role('button', name='Save plan', exact=True)).to_be_enabled()
        assert pins(page) == PLAN_A
        no_gps(page)
        print(name, 'PASS: injected storage denial is visible and recoverable', flush=True)

if __name__ == '__main__':
    with sync_playwright() as p:
        for name in os.getenv('LINE_TEST_BROWSERS','chromium,webkit').split(','):
            opts = {'args':['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--enable-unsafe-swiftshader']} if name == 'chromium' else {}
            browser = getattr(p,name).launch(**opts)
            try:
                run(browser,name)
            finally:
                browser.close()
