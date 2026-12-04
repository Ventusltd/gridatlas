"""G203-SWARM-05: exact composed route, real service worker and CacheStorage.
Run with the existing candidate HTTP server at 127.0.0.1:8873.
No production deployment; browser emulation is not physical iPhone acceptance.
"""
import os
import json
import socket
import subprocess
import time
from urllib.request import urlopen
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

class OriginOutage:
    """Stop the actual local candidate HTTP origin, not the browser network stack."""
    def __init__(self):
        assert ORIGIN == 'http://127.0.0.1:8873', 'Dedicated CI origin required'
        self.process = None

    def start(self):
        assert self.process is None
        self.process = subprocess.Popen(
            ['node', str(ROOT / 'serve.mjs'), '8873'],
            cwd=ROOT.parents[1], stdout=subprocess.DEVNULL)
        try:
            deadline = time.monotonic() + 30
            while time.monotonic() < deadline:
                if self.process.poll() is not None:
                    raise RuntimeError('Dedicated origin exited during startup')
                try:
                    with urlopen(URL, timeout=1) as response:
                        if response.status == 200:
                            return
                except OSError:
                    time.sleep(0.2)
            raise RuntimeError('Dedicated origin did not start')
        except BaseException:
            self.close()
            raise

    def close(self):
        if self.process is not None:
            self.process.terminate()
            try:
                self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=5)
            self.process = None

    def disconnect(self):
        self.close()
        # Independently prove that the TCP listener is actually unavailable.
        try:
            with socket.create_connection(('127.0.0.1', 8873), timeout=1):
                pass
        except ConnectionRefusedError:
            print('ORIGIN OUTAGE: TCP connection refused', flush=True)
            return
        raise AssertionError('Origin still reachable after shutdown')


def offline_reload(page, ctx, outage, label):
    before = page.evaluate("""async () => {
      const registration = await navigator.serviceWorker.getRegistration(location.href);
      const saved = await caches.match(new URL('__saved-field-plan__', location.href),
        {cacheName:'ventus-satnav-offline-plans-v1'});
      return {url:location.href, online:navigator.onLine,
        controller:navigator.serviceWorker.controller?.scriptURL ?? null,
        scope:registration?.scope ?? null, active:registration?.active?.state ?? null,
        cached:!!saved, cachedStatus:saved?.status ?? null};
    }""")
    print('OFFLINE PRECONDITION', label, json.dumps(before), flush=True)
    navigation = []
    def failed(request):
        if request.is_navigation_request():
            navigation.append({'failed': request.url, 'error': request.failure})
    def responded(response):
        if response.request.is_navigation_request():
            navigation.append({'response': response.url, 'status': response.status})
    page.on('requestfailed', failed)
    page.on('response', responded)
    try:
        if outage:
            outage.disconnect()
        else:
            ctx.set_offline(True)
        # Do not retry or substitute goto: the original reload remains required.
        return page.reload(wait_until='domcontentloaded', timeout=30000)
    finally:
        print('OFFLINE NAVIGATION', label, json.dumps(navigation), flush=True)
        page.remove_listener('requestfailed', failed)
        page.remove_listener('response', responded)


def run(browser, name, outage=None):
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
        response = offline_reload(page, ctx, outage, 'saved-plan')
        assert response is not None and response.status == 200
        expect(page.get_by_role('heading', name='Saved field plan')).to_be_visible()
        expect(page.locator('#summary')).to_contain_text('2 pins')
        expect(page.locator('#pin')).to_have_text('Pin 1 of 2')
        page.get_by_role('button', name='Next pin').click()
        expect(page.locator('#pin')).to_have_text('Pin 2 of 2')
        no_gps(page)
        if outage:
            outage.start()
        else:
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
        response = offline_reload(page, ctx, outage, 'no-saved-plan')
        assert response is not None and response.status == 503
        expect(page.locator('body')).to_contain_text('no saved field plan')
        no_gps(page)
        print(name, 'PASS: save, explicit restore, replacement, offline viewer, online recovery, generation isolation, forget, offline 503, GPS remains off', flush=True)
    if outage:
        outage.start()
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
            outage = OriginOutage() if os.getenv('G203_REAL_ORIGIN_OUTAGE') == '1' else None
            print('OFFLINE MODE', name, 'real-origin-outage' if outage else 'browser-emulation', flush=True)
            if outage:
                outage.start()
            try:
                browser = getattr(p,name).launch(**opts)
                try:
                    run(browser,name,outage)
                finally:
                    browser.close()
            finally:
                if outage:
                    outage.close()
