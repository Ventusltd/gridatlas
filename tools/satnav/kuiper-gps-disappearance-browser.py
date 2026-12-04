"""Bounded, coordinate-free GPS disappearance diagnostic for integrated SatNav.
Run with explicit ORIENT_GENERATION and ORIENT_BROWSER, under existing preview server.
Synthetic GPS only; never install this on a physical field survey.
ORIENT_EXPECT_TD1=1 deliberately verifies the historical clear-on-future defect.
"""
import json
import os
from playwright.sync_api import expect, sync_playwright

GEN = os.environ["ORIENT_GENERATION"]
BROWSER = os.environ.get("ORIENT_BROWSER", "chromium")
EXPECT_TD1 = os.environ.get("ORIENT_EXPECT_TD1") == "1"
GPS = """(() => {
 let generation=0, current=null;
 const callbacks=new Map(), starts=[], stops=[], trace=[];
 const push=(type,extra={})=>{
   const p=document.querySelector('#satnav-compact'), a=p?.satnavSurvey, f=a?.getFix();
   const row={type,mono:performance.now(),wall:Date.now(),hidden:document.hidden,
      generation:current,tracking:a?.isTracking()??false,
      fixTimestamp:f?.timestampMs??null,fixAge:f?Date.now()-f.timestampMs:null,
      arrow:!!document.querySelector('#orient17a-arrow:not([hidden])'),...extra};
   if(trace.length===128)trace.shift();trace.push(row);
 };
 Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
   watchPosition(success,error){current=++generation;callbacks.set(current,{success,error});starts.push(current);push('watch-start');return current;},
   clearWatch(id){stops.push(id);if(current===id)current=null;push('watch-stop',{watchId:id});}
 }});
 Object.defineProperty(window,'DeviceOrientationEvent',{configurable:true,value:class extends Event{static async requestPermission(){return 'granted';}}});
 window.__kuiperDiag={trace,starts,stops,push,emit(ts,id=current){
   const cb=callbacks.get(id);if(!cb)throw Error('unknown synthetic watch');
   push('callback-before',{callbackGeneration:id,incomingTimestamp:ts,incomingAge:Date.now()-ts});
   cb.success({timestamp:ts,coords:{longitude:-0.12,latitude:51.5,accuracy:3}});
   push('callback-after',{callbackGeneration:id,incomingTimestamp:ts});
 },attach(){
   const p=document.querySelector('#satnav-compact'),m=p.satnavSurvey.getMap();
   p.addEventListener('satnav:fix',e=>push(e.detail?'fix-published':'fix-cleared'));
   p.addEventListener('satnav:stop',()=>push('tracking-stop'));
   for(const type of ['rotatestart','rotateend','moveend'])m.on(type,()=>push(type));
   document.addEventListener('visibilitychange',()=>push('visibility'));
 }};
})();"""
EMIT_HEADING = """()=>{const e=new Event('deviceorientation');Object.defineProperties(e,{webkitCompassHeading:{value:0},webkitCompassAccuracy:{value:3},beta:{value:0},gamma:{value:0}});window.dispatchEvent(e);}"""
HIDE = """()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'));}"""
SHOW = """()=>{delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));return Date.now();}"""
STATE = """()=>{const a=document.querySelector('#satnav-compact').satnavSurvey,f=a.getFix();return {tracking:a.isTracking(),timestamp:f?.timestampMs??null,starts:window.__kuiperDiag.starts,stops:window.__kuiperDiag.stops};}"""

def main():
    with sync_playwright() as p:
        opts={"args":["--use-gl=angle","--use-angle=swiftshader","--enable-webgl","--enable-unsafe-swiftshader"]} if BROWSER=="chromium" else {}
        browser=getattr(p,BROWSER).launch(**opts)
        ctx=browser.new_context(viewport={"width":393,"height":852},has_touch=True)
        ctx.add_init_script(GPS)
        page=ctx.new_page()
        errors=[]
        page.on("pageerror",lambda e:errors.append(type(e).__name__))
        try:
            page.goto(f"http://127.0.0.1:8873/atlas/v/{GEN}/",wait_until="domcontentloaded",timeout=90000)
            page.wait_for_function("""()=>{const a=document.querySelector('#satnav-compact')?.satnavSurvey;return a?.getMap()?.getLayer('l-sat')&&document.querySelector('#satnav-walk-start')&&document.querySelector('#field-compass-toggle')}""",timeout=120000)
            page.evaluate("()=>window.__kuiperDiag.attach()")
            if not page.locator("#satnav-compact").is_visible(): page.locator("#satnav-toggle").tap()
            page.evaluate("()=>document.querySelector('#satnav-compact').satnavSurvey.replacePlan([[-.12,51.5],[-.12,51.501]])")
            page.locator("#satnav-walk-mode").select_option("direct")
            page.locator("#satnav-walk-start").tap()
            def fresh():
                return page.evaluate("()=>{const t=Date.now();window.__kuiperDiag.emit(t);return t}")
            def state(): return page.evaluate(STATE)
            def keep(ts,reason):
                s=state();assert s["tracking"] and s["timestamp"]==ts and s["starts"]==[1] and not s["stops"],(reason,s)
                page.evaluate("reason=>window.__kuiperDiag.push(reason)",reason)
            ts=fresh()
            page.locator("#field-compass-toggle").tap()
            for _ in range(4):
                ts=fresh();page.evaluate(EMIT_HEADING);page.wait_for_timeout(120)
            expect(page.locator("#orient17a-arrow")).to_be_visible(timeout=10000)
            keep(ts,"initial-fresh")
            # Return nothing: jumpTo returns the Map, and serialising it stalls the harness > 10 s, so the fix
            # legitimately expires (the source of the earlier "null fix after rotation").
            page.evaluate("()=>{window.__GRIDATLAS_V9_MAP__.jumpTo({bearing:90});}")
            keep(ts,"rotation-alone")
            page.evaluate("t=>window.__kuiperDiag.emit(t-1000)",ts)
            keep(ts,"delayed-after-rotation")
            page.evaluate("t=>window.__kuiperDiag.emit(t)",ts)
            keep(ts,"duplicate-after-rotation")
            page.wait_for_timeout(3400)
            expect(page.locator("#orient17a-arrow")).to_be_hidden(timeout=2000)
            keep(ts,"compass-expired-gps-retained")
            ts=fresh()
            page.evaluate("()=>window.__kuiperDiag.emit(Date.now()+5000)")
            if EXPECT_TD1:
                assert state()["timestamp"] is None,"historical TD-1 no longer reproduced"
                page.evaluate("()=>window.__kuiperDiag.push('historical-td1-reproduced')")
            else: keep(ts,"future-reading-rejected-current-retained")
            ts=fresh()
            page.evaluate(HIDE);assert state()["timestamp"] is None,"hidden fix not cleared"
            page.evaluate("t=>window.__kuiperDiag.emit(t)",ts)
            page.evaluate(SHOW)
            page.evaluate("t=>window.__kuiperDiag.emit(t)",ts)
            assert state()["timestamp"] is None,"pre-resume callback accepted"
            page.wait_for_timeout(100);ts=fresh();keep(ts,"foreground-fresh-recovery")
            assert not errors,errors
            print(json.dumps({"result":"pass","generation":GEN,"browser":BROWSER,"historical_td1_mode":EXPECT_TD1,"physical_device":False}))
        finally:
            if not page.is_closed():
                print(json.dumps({"diagnostic":page.evaluate("()=>window.__kuiperDiag?.trace??[]"),"page_error_types":errors}),flush=True)
            ctx.close();browser.close()

if __name__=="__main__":main()
