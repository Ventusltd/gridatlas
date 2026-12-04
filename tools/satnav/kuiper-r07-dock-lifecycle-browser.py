"""R07 isolated real-browser dock lifecycle regression (not full-app acceptance)."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

DOCK = Path(os.getenv('KUIPER_DOCK_SOURCE', str(Path(__file__).resolve().parents[2] / 'atlas/modules/20261204-kuiper-r07-dock-lifecycle.js')))
CONTROLS = '''<button id="satnav-toggle" aria-expanded="false">SatNav</button>
<div id="gridatlas-mobile-tray"><button>Home</button><button>Grid</button><button>Subs</button><button>Tools</button><button>Other</button></div>
<button id="gridatlas-dash-toggle">Layers</button>'''
FIXTURE = '<!doctype html><html><head></head><body><div id="full"></div><input id="selection" type="checkbox" checked></body></html>'


def install(page):
    page.evaluate('''html=>{document.body.insertAdjacentHTML('beforeend',html);
      const ids=['satnav-toggle','gridatlas-mobile-tray','gridatlas-dash-toggle'];
      window.originals=ids.map(id=>document.getElementById(id));
      window.clicks=[0,0,0];
      originals.forEach((node,i)=>node.addEventListener('click',()=>clicks[i]++));}''', CONTROLS)


def check(page, parent):
    dock = page.locator('#g203-native-dock')
    expect(dock).to_have_count(1)
    assert page.evaluate('''parent=>{const d=document.querySelector('#g203-native-dock');
      return d.parentElement===(parent==='body'?document.body:document.getElementById(parent))
        && originals.every(n=>n.parentElement===d && document.getElementById(n.id)===n)
        && document.querySelector('#selection').checked;}''', parent)
    for selector in ('#satnav-toggle','#gridatlas-mobile-tray>button:nth-child(2)', '#gridatlas-dash-toggle'):
        node=page.locator(selector)
        expect(node).to_be_visible()
        rect=node.bounding_box()
        assert rect and rect['width']>=44 and rect['height']>=44, (selector,rect)
        node.click()


def normal(browser):
    page=browser.new_page(viewport={'width':320,'height':568},has_touch=True)
    try:
        page.set_content(FIXTURE)
        install(page)
        page.add_script_tag(path=str(DOCK))
        check(page,'body')
        page.evaluate('''()=>{Object.defineProperty(document,'fullscreenElement',{configurable:true,value:document.getElementById('full')});document.dispatchEvent(new Event('fullscreenchange'));}''')
        check(page,'full')
        page.evaluate('''()=>{delete document.fullscreenElement;document.dispatchEvent(new Event('fullscreenchange'));window.dispatchEvent(new Event('pageshow'));}''')
        check(page,'body')
        assert page.evaluate('window.clicks')==[3,3,3]
        assert page.locator('#g203-native-dock-style').count()==1
    finally:
        page.close()


def deferred(browser):
    page=browser.new_page(viewport={'width':320,'height':568},has_touch=True)
    try:
        page.set_content(FIXTURE)
        page.add_script_tag(path=str(DOCK))
        # Suspend before native controls exist; resume before asynchronous shell mount.
        page.evaluate("()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));}")
        # Repeat suspend/resume: a once-only pagehide handler cannot protect later cycles.
        page.evaluate("()=>{window.dispatchEvent(new Event('pagehide'));window.dispatchEvent(new Event('pageshow'));}")
        install(page)
        check(page,'body')
        assert page.evaluate('window.clicks')==[1,1,1]
    finally:
        page.close()


if __name__=='__main__':
    failures=[]
    with sync_playwright() as p:
        for name in os.getenv('KUIPER_BROWSER','chromium,webkit').split(','):
            options={}
            if name=='chromium' and os.getenv('KUIPER_CHROMIUM_EXECUTABLE'):
                options['executable_path']=os.environ['KUIPER_CHROMIUM_EXECUTABLE']
            browser=getattr(p,name).launch(**options)
            try:
                for case in (normal,deferred):
                    try:
                        case(browser)
                        print(name,case.__name__,'PASS',flush=True)
                    except Exception as exc:
                        failures.append((name,case.__name__,str(exc)))
                        print(name,case.__name__,'FAIL',str(exc),flush=True)
            finally:
                browser.close()
    assert not failures, failures
