import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const root=new URL('../../',import.meta.url);
function extract(s){const a=s.indexOf("    // G203 viewport path:"),b=s.indexOf("    async function hydrateLayer(layerId)",a);if(a<0||b<0)throw Error("missing anchors");return [s.slice(0,a),s.slice(a,b),s.slice(b)];}
async function suite(candidate,baseline){
 let checks=0;function check(v,msg){if(!v)throw Error(msg);checks++;}
 function harness(block){
   let now=0,id=0,west=0,eligible=true,fail=true,hold=false,active=0,maxActive=0;
   const timers=new Map(),events=new Map(),calls=[],rendered=[],pending=[];
   const state={loading:false,loaded:false,status:"WAIT"};
   const source={setData(fc){rendered.push(fc.features.map(x=>x.id));}};
   const map={getSource:()=>source,getBounds:()=>({getWest:()=>west,getSouth:()=>0,getEast:()=>west+1,getNorth:()=>1}),on:(e,fn)=>events.set(e,fn)};
   const api={viewportFeatures(w){calls.push({time:now,west:w});active++;maxActive=Math.max(active,maxActive);const p=hold?new Promise((resolve,reject)=>pending.push({resolve:()=>resolve([{id:w}]),reject:()=>reject(Error("offline"))})):fail?Promise.reject(Error("offline")):Promise.resolve([{id:w}]);return p.finally(()=>active--);}};
   Function("map","RUNTIME_STATE","regionalEligible","updateUIState","window","performance","setTimeout","clearTimeout","console",block)(map,{ukpn_secondary:state},()=>eligible,(_,s)=>{state.status=s;},{__GRIDATLAS_MODULES__:{ukpnSecondary:api}},{now:()=>now},(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id;},n=>timers.delete(n),{error(){}});
   async function flush(){for(let i=0;i<12;i++)await Promise.resolve();}
   async function advance(target){let count=0;while(true){const due=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;if(++count>500)throw Error("timer loop");now=due[1].at;timers.delete(due[0]);due[1].fn();await flush();}now=target;await flush();}
   return {calls,rendered,state,pending,timers,advance,flush,get maxActive(){return maxActive;},setFail(v){fail=v;},setHold(v){hold=v;},async move(w){west=w;events.get("moveend")();await flush();},async select(v){eligible=v;events.get("moveend")();await flush();},async remove(){events.get("remove")?.();await flush();}};
 }
 const h=harness(candidate), old=harness(baseline);
 for(let t=0;t<30000;t+=500){await h.advance(t);await h.move(t/100000);await old.advance(t);await old.move(t/100000);check(h.timers.size<=1,"timer duplication");}
 await h.advance(30000);
 check(JSON.stringify(h.calls.map(x=>x.time))===JSON.stringify([0,1000,3000,7000,15000]),"30s retry times");
 check(old.calls.length===60,"baseline mutation must reproduce 60 attempts");
 check(h.state.status==="FAIL","failure label");
 h.setFail(false);await h.advance(31000);
 check(h.calls.length===6&&h.calls[5].time===31000,"stationary recovery at deadline");
 check(h.state.status==="OK"&&h.rendered.at(-1)[0]===0.295,"latest viewport recovered");
 h.setFail(true);await h.move(1);await h.advance(31999);check(h.calls.length===7,"success resets retry to 1s");await h.advance(32000);check(h.calls.length===8,"retry after reset");
 await h.select(false);check(h.timers.size===0&&h.state.status==="WAIT","disable cancels retry");await h.advance(60000);check(h.calls.length===8,"no disabled work");
 h.setFail(false);await h.select(true);check(h.calls.length===9&&h.state.status==="OK","reenable recovers");
 const late=harness(candidate);late.setHold(true);await late.move(1);for(let i=2;i<20;i++)await late.move(i);check(late.calls.length===1&&late.maxActive===1,"in-flight dedup");
 late.pending[0].reject();await late.flush();check(late.state.status==="FAIL"&&late.timers.size===1,"stale failure throttled");
 await late.advance(999);check(late.calls.length===1,"stale failure cannot bypass deadline");late.setHold(false);late.setFail(false);await late.advance(1000);check(late.calls.length===2&&late.calls[1].west===19,"latest request only");check(late.rendered.at(-1)[0]===19,"latest rendered");
 const stale=harness(candidate);stale.setHold(true);await stale.move(1);await stale.move(2);stale.pending[0].resolve();await stale.flush();check(stale.calls.length===2&&stale.rendered.length===0,"stale success not rendered");
 await stale.select(false);stale.pending[1].resolve();await stale.flush();check(stale.state.status==="WAIT"&&stale.rendered.at(-1).length===0,"late success after disable ignored");check(stale.timers.size===0,"disabled timer absent");
 const cap=harness(candidate);await cap.move(0);await cap.advance(121000);check(JSON.stringify(cap.calls.map(x=>x.time))===JSON.stringify([0,1000,3000,7000,15000,31000,61000,91000,121000]),"30s cap");await cap.remove();await cap.advance(200000);check(cap.calls.length===9&&cap.timers.size===0,"map removal cancels");
 return {assertions:checks,baselineAttempts30s:old.calls.length,candidateAttempts30s:5,recoveryAtMs:31000,capMs:30000};
}
const candidate=extract(readFileSync(new URL('atlas/modules/20261204-kuiper-ukpn-retry-native-viewport.js',root),'utf8'));
const baseline=extract(readFileSync(new URL('atlas/modules/g203-regional-native-viewport.js',root),'utf8'));
if(candidate[0]!==baseline[0]||candidate[2]!==baseline[2])throw Error('outside-block change');
console.log(JSON.stringify(await suite(candidate[1],baseline[1])));
