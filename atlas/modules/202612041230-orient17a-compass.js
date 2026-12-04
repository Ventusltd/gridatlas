/* ORIENT-17A (V9.221 monotonic compass time domain + R01 guidance boundary): compact view of the existing survey GPS and manual controller.
 * No new map, GPS watch or camera writer. Local WMM2025 reference with strict acquisition gates. */
void async function(){
 const root=new URL('../../../',location.href);
 const [{geometry,relativeGuidance},{eligibleObservation,createReference,stableLabel},{createHeadingFilter},{createEventClock}]=await Promise.all([
   import(new URL('tools/satnav/orientation/orient17a-v9221-navigation.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9221-heading.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-heading-filter.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9221-event-clock.mjs',root))]);
 let mounted=false;
 function mount(){
  const panel=document.getElementById('satnav-compact'),api=panel?.satnavSurvey;
  if(mounted||!api)return;mounted=true;
  const controls=document.createElement('section');controls.id='field-compass';
  controls.innerHTML='<button id="field-compass-toggle" type="button" aria-pressed="false">Compass</button><div id="field-compass-reading" role="status"></div>';
  panel.querySelector('#satnav-field-tools').prepend(controls);
  const card=document.createElement('section');card.id='orient17a-direction';card.hidden=true;card.setAttribute('aria-label','Manual orientation');
  card.innerHTML='<svg id="orient17a-arrow" aria-hidden="true" viewBox="0 0 48 48" hidden><path fill="currentColor" d="M24 3 43 43 24 33 5 43Z"/></svg><div><strong id="orient17a-label">Direction uncertain</strong><div id="orient17a-distance"></div><small id="orient17a-reason"></small></div>';
  const css=document.createElement('style');css.textContent='#orient17a-direction{position:fixed;z-index:10028;right:max(8px,env(safe-area-inset-right,0px));top:max(72px,calc(env(safe-area-inset-top,0px) + 60px));max-width:min(180px,calc(100vw - 16px));padding:8px;border:1px solid #367078;border-radius:6px;background:#081820;color:#e4f7f7;display:flex;align-items:center;gap:6px;font:13px/1.3 system-ui;pointer-events:none}#orient17a-direction[hidden],#orient17a-arrow[hidden]{display:none!important}#orient17a-arrow{width:46px;height:46px;flex-shrink:0}#orient17a-reason{display:block;color:#b6d4d6}body:has(#gridatlas-menu-bar .gm-open) #orient17a-direction{visibility:hidden}';
  document.head.append(css);
  const toggle=controls.querySelector('button'),reading=controls.querySelector('#field-compass-reading'),arrow=card.querySelector('svg'),label=card.querySelector('strong'),distance=card.querySelector('#orient17a-distance'),reason=card.querySelector('small');
  let state='stopped',epoch=0,handler=null,raw=null,frame=null;
  const filter=createHeadingFilter(),reference=createReference(),eventClock=createEventClock();let priorLabel=null;
  const resetHeading=()=>{filter.reset();reference.reset();priorLabel=null;raw=null;};
  const screenAngle=()=>window.screen.orientation?.angle??window.orientation??0;
  function attach(){const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;if(card.parentElement!==host)host.append(card);}
  function render(){
   attach();const mode=document.getElementById('satnav-walk-mode');
   const active=mode?.value==='direct'&&api.isTracking()&&document.getElementById('satnav-walk-stop')?.hidden===false;
   card.hidden=!active;
   const target=panel.satnavOrientationTarget;
   const fix=api.getFix(),now=Date.now(),age=raw?eventClock.now()-raw.timestampMs:Infinity,fresh=age>=0&&age<=3000;
   const metrics=geometry(fix,target,now);
   let trueHeading=null;
   // Compass age is measured monotonically; only the comparison instant is wall time.
   if(state==='active'&&raw&&raw.frame===screenAngle()&&fresh&&!document.hidden){
    trueHeading=reference.resolve({...raw,timestampMs:now-age},fix,now);
   }
   if(raw&&(!fresh||!fix||!Number.isFinite(metrics.distanceM)))resetHeading();
   const guide=relativeGuidance(metrics,trueHeading,now);
   // SVGElement does not reflect HTMLElement.hidden; use the actual DOM attribute.
   const arrowHidden=!Number.isFinite(guide.relativeDeg)||card.hidden;
   arrow.toggleAttribute('hidden',arrowHidden);
   arrow.style.transform=arrowHidden?'none':'rotate('+guide.relativeDeg+'deg)';
   priorLabel=stableLabel(guide,priorLabel);label.textContent=priorLabel;
   distance.textContent=Number.isFinite(guide.distanceM)?(guide.distanceM<1000?Math.round(guide.distanceM)+' m':(guide.distanceM/1000).toFixed(2)+' km')+' straight line':'';
   reason.textContent=guide.reason||(trueHeading?.source?.altitudeAssumed?'Altitude assumed · compass not independently cross-checked':'Compass not independently cross-checked');
   if(state==='active')reading.textContent=raw&&fresh?'Compass reading · '+(trueHeading?'true reference':'reference unverified'):'Waiting for fresh compass';
  }
  function invalidate(){resetHeading();frame=screenAngle();eventClock.reset();render();}
  function stop(status='stopped'){epoch++;if(handler){window.removeEventListener('deviceorientation',handler);window.removeEventListener('deviceorientationabsolute',handler);}handler=null;resetHeading();state=status;toggle.setAttribute('aria-pressed','false');reading.textContent='Compass '+status;render();}
  toggle.onclick=async()=>{
   if(state==='active'||state==='pending'){stop();return;}
   const sensor=window.DeviceOrientationEvent;
   if(!window.isSecureContext||!sensor){stop('unsupported');return;}
   state='pending';reading.textContent='Compass permission pending';const own=++epoch;
   try{
    if(typeof sensor.requestPermission==='function'&&await sensor.requestPermission(true)!=='granted'){if(own===epoch)stop('denied');return;}
    if(own!==epoch||document.hidden)return;
    state='active';toggle.setAttribute('aria-pressed','true');invalidate();
    handler=event=>{
     if(own!==epoch||state!=='active'||document.hidden)return;
     if(screenAngle()!==frame){invalidate();return;}
     // A wholly absent sample is not evidence against a previous observation.
     // Do not consume its timestamp, refresh the filter, or extend freshness.
     const empty=['alpha','beta','gamma','webkitCompassHeading','webkitCompassAccuracy'].every(key=>event[key]==null);
     if(empty){render();return;}
     const t=eventClock.stamp(event);
     if(t===null)return;
     const obs=eligibleObservation(event,frame,t);
     if(!obs)resetHeading();
     else raw=filter.push(obs);
     render();
    };
    window.addEventListener('deviceorientation',handler);
    window.addEventListener('deviceorientationabsolute',handler);
   }catch{if(own===epoch)stop('unavailable');}
  };
  window.screen.orientation?.addEventListener('change',invalidate);
  window.addEventListener('orientationchange',invalidate);
  panel.addEventListener('satnav:fix',render);panel.addEventListener('satnav:pins',render);panel.addEventListener('satnav:stop',()=>stop());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop('suspended');else render();});
  document.addEventListener('fullscreenchange',render);document.addEventListener('webkitfullscreenchange',render);
  let timer=setInterval(render,250);window.addEventListener('pagehide',()=>{clearInterval(timer);stop('suspended');});
  window.addEventListener('pageshow',event=>{if(event.persisted){clearInterval(timer);timer=setInterval(render,250);render();}});
  render();
 }
 document.addEventListener('satnav:ready',mount);mount();
}().catch(error=>console.error('ORIENT17A compass failed',error));
