"""V9.219: real-browser measurement of fresh compass samples dropped by the event clock.
Dispatches synthetic deviceorientation events (stamped by the browser) and counts
how many each clock rejects. A fresh sample must never be rejected."""
import json,os
from playwright.sync_api import sync_playwright
name=os.environ['ORIENT_BROWSER']
with sync_playwright() as p:
    browser=getattr(p,name).launch()
    total={'browser':name,'samples':0,'legacy_v9214_dropped':0,'v9219_dropped':0}
    for _ in range(4):
        with browser.new_context() as ctx:
            page=ctx.new_page()
            page.goto('http://127.0.0.1:8873/atlas/v/202612041045/current.json')
            r=page.evaluate("""async()=>{
              const L=await import('/tools/satnav/orientation/orient17a-v9214-event-clock.mjs');
              const N=await import('/tools/satnav/orientation/orient17a-v9219-event-clock.mjs');
              const l=L.createEventClock(),n=N.createEventClock();l.reset();n.reset();
              await new Promise(r=>setTimeout(r,20));
              let lr=0,nr=0,k=500;
              for(let i=0;i<k;i++){const e=new Event('deviceorientation');
                if(l.stamp(e)===null)lr++;if(n.stamp(e)===null)nr++;
                await new Promise(r=>setTimeout(r,4));}
              return {lr,nr,k};}""")
            total['samples']+=r['k'];total['legacy_v9214_dropped']+=r['lr'];total['v9219_dropped']+=r['nr']
    browser.close()
print('V9.219 event-clock browser measurement',json.dumps(total),flush=True)
assert total['v9219_dropped']==0,total
