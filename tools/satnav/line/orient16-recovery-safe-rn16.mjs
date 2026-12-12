// SPDX-License-Identifier: Apache-2.0
// ORIENT-16 derived candidate: pure recovery ownership; no GPS watch, camera writes or network service.
import {createRouteFollower} from './route-follower.mjs';
export const policies = Object.freeze({
 walking:Object.freeze({margin:20,accuracy:15,maxSpeed:3,fixAge:8000,confirm:3,span:2000}),
 driving:Object.freeze({margin:35,accuracy:30,maxSpeed:55,fixAge:5000,confirm:3,span:2000}),
 direct:Object.freeze({accuracy:30,fixAge:10000})
});
const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
const finite=n=>Number.isFinite(n);
export function createRecovery({maths,provider=null,clock=Date.now,timeoutMs=8000,cooldownMs=10000,maxAttempts=3}){
 if(!finite(timeoutMs)||timeoutMs<=0||!finite(cooldownMs)||cooldownMs<0)throw Error('INVALID_BUDGET');
 if(!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>10)throw Error('INVALID_ATTEMPTS');
 let attempts=0,terminal=false;
 let mode='walking',target=null,objective='shortest',revision=0,serial=0,fix=null,last=-Infinity,online=true,active=false,paused=false;
 let route=null,pending=null,progress=null,off=[],attemptAt=-Infinity,status='choose',output=null;
 const now=()=>clock();
 const policy=()=>policies[mode];
 const usable=(f,t)=>f&&point([f.longitude,f.latitude])&&finite(f.accuracyM)&&f.accuracyM>=0&&f.accuracyM<=policy().accuracy&&finite(f.timestampMs)&&f.timestampMs<=t&&t-f.timestampMs<=policy().fixAge;
 const clearOutput=()=>{output=null;};
 function cancel(){const p=pending;pending=null;if(p)p.abort.abort();}
 function clearRoute(){route=null;progress=null;off=[];clearOutput();}
 function invalidate(next){cancel();clearRoute();status=next;}
 function snapshot(){
  return {mode,target:target?.slice()??null,objective,revision,status,active,follow:!paused,
    request:pending?.id??null,geometry:output?.kind==='route'?structuredClone(route.geometry):null,
    instruction:output?structuredClone(output):null};
 }
 function setJourney({mode:m,target:t,objective:o='shortest'}){
  if(!Object.hasOwn(policies,m)||!point(t)||!['shortest','fastest'].includes(o)||(m!=='driving'&&o!=='shortest'))throw Error('INVALID_JOURNEY');
  revision++;invalidate('ready');mode=m;target=t.slice();objective=o;active=false;attemptAt=-Infinity;attempts=0;terminal=false;
  // Explicit mode selection is required. Existing fix and camera pause are retained.
  return snapshot();
 }
 function start(sample){
  if(!target)return snapshot();
  active=true;status='waiting-gps';
  // Explicit priming never falls back to a previous journey's observation.
  // No-argument callers retain the original contract.
  if(arguments.length===0)return tick();
  const previous=fix;
  fix=null;
  // The camera can legitimately supply the same accepted observation when
  // starting a different destination. Never accept a conflicting duplicate.
  if(previous&&sample?.timestampMs===last&&
     sample.longitude===previous.longitude&&sample.latitude===previous.latitude&&sample.accuracyM===previous.accuracyM){
   fix={...sample};
   return tick();
  }
  return ingest(sample);
 }
 function stop(){active=false;invalidate('stopped');return snapshot();}
 function pause(){paused=true;return snapshot();}
 function resume(){paused=false;return snapshot();}
 function network(value){
  online=Boolean(value);
  if(active&&mode!=='direct'&&!online)invalidate('offline');
  if(online&&status==='offline'){attemptAt=-Infinity;status='waiting-gps';return tick();}
  return snapshot();
 }
 function requestRoute(t){
  if(pending||!active||mode==='direct'||!online||!usable(fix,t))return;
  if(!provider||terminal){status='unavailable';return;}
  if(attempts>=maxAttempts){status='retry-exhausted';return;}
  if(t-attemptAt<cooldownMs){status='retry-wait';return;}
  attemptAt=t;attempts++;clearRoute();status='routing';
  const job={id:++serial,revision,deadline:t+timeoutMs,abort:new AbortController()};
  pending=job;
  const req={mode,objective,target:target.slice(),origin:[fix.longitude,fix.latitude],revision,requestId:job.id,signal:job.abort.signal};
  const current=()=>pending===job&&job.revision===revision&&active&&online&&mode===req.mode;
  Promise.resolve().then(()=>{if(current())return provider(req);}).then(result=>{
   if(!current())return;
   if(now()>=job.deadline||!usable(fix,now())){invalidate('waiting-gps');return;}
   pending=null;
   if(result?.terminal===true){terminal=true;invalidate('unavailable');return;}
   if(result?.eligible!==true||result?.graphRevision==null||result?.requestId!==job.id||result?.revision!==revision||result?.mode!==mode||result?.objective!==objective){invalidate('unavailable');return;}
   try{
    const geometry=structuredClone(result.geometry);
    const coords=geometry?.coordinates;
    const close=(a,b)=>point(a)&&point(b)&&maths.distanceKm(...a,...b)*1000<=policy().accuracy;
    if(!Array.isArray(coords)||!close(coords[0],req.origin)||!close(coords.at(-1),req.target)){terminal=true;invalidate('unavailable');return;}
    const locate=createRouteFollower(geometry,maths);
    const maneuvers=Array.isArray(result.maneuvers)?result.maneuvers.filter(s=>['left','right'].includes(s.kind)&&
      Number.isSafeInteger(s.offsetMm)&&s.offsetMm>0&&Number.isInteger(s.vertexIndex)&&s.vertexIndex>0&&s.vertexIndex<coords.length-1&&
      point(s.coordinate)&&s.coordinate.every((n,i)=>n===coords[s.vertexIndex][i])):[];
    route={geometry,locate,maneuvers,graphRevision:result.graphRevision};
    status='tracking';evaluate(fix,now());
   }catch{invalidate('unavailable');}
  }).catch(()=>{if(current())invalidate('unavailable');});
 }
 function evaluate(f,t){
  clearOutput();
  if(mode==='direct'){
   const d=maths.distanceKm(f.longitude,f.latitude,...target)*1000;
   const b=d>f.accuracyM?maths.initialBearingDeg(f.longitude,f.latitude,...target):null;
   if(!finite(d)||d<0){status='uncertain';return;}
   status='manual';output={kind:'direct',distanceM:d,bearingDeg:finite(b)?b:null};return;
  }
  if(!online){invalidate('offline');return;}
  if(!route){requestRoute(t);return;}
  const p=route.locate(f,t);
  if(p.status!=='ok'||!finite(p.progressM)||!finite(p.offsetM)){off=[];status='uncertain';return;}
  const q=policy();
  if(p.offsetM-f.accuracyM>q.margin){
   status='suspect';if(off.at(-1)!==f.timestampMs)off.push(f.timestampMs);
   if(off.length>q.confirm)off.shift();
   if(off.length===q.confirm&&off.at(-1)-off[0]>=q.span){invalidate('deviated');requestRoute(t);}
   return;
  }
  off=[];
  if(progress){
   const dt=(f.timestampMs-progress.time)/1000;
   const allowance=q.maxSpeed*Math.max(0,dt)+f.accuracyM+progress.accuracy+10;
   if(dt<0||Math.abs(p.progressM-progress.metres)>allowance){status='uncertain';return;}
  }
  progress={metres:p.progressM,time:f.timestampMs,accuracy:f.accuracyM};
  status='tracking';
  const next=mode==='walking'&&route.maneuvers.find(s=>s.offsetMm/1000>p.progressM&&s.offsetMm/1000-p.progressM<=65);
  const junction=next?{kind:next.kind,distanceM:next.offsetMm/1000-p.progressM}:null;
  output={kind:'route',junction,remainingM:p.remainingM,segmentIndex:p.segmentIndex,next:route.geometry.coordinates[p.segmentIndex+1].slice(),graphRevision:route.graphRevision};
 }
 function tick(){
  if(!active)return snapshot();
  const t=now();
  if(!usable(fix,t)){invalidate('waiting-gps');return snapshot();}
  if(mode!=='direct'&&!online){invalidate('offline');return snapshot();}
  if(pending&&t>=pending.deadline){invalidate('timeout');return snapshot();}
  if(!pending)evaluate(fix,t);
  return snapshot();
 }
 function ingest(f){
  const t=now();
  if(!active)return snapshot();
  if(!finite(f?.timestampMs)||f.timestampMs<=last)return tick();
  // A future timestamp must not poison the ordering ledger.
  if(f.timestampMs>t){invalidate('waiting-gps');return snapshot();}
  last=f.timestampMs;fix={...f};
  return tick();
 }
 return {setJourney,start,stop,pause,resume,network,ingest,tick,snapshot};
}
