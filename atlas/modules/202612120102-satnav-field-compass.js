/* CC001 circular steering: presentation-only successor to ORIENT-17A.
 * No new map, GPS watch or camera writer. Local WMM2025 reference with strict acquisition gates. */
void async function(){
 const root=new URL('../../../',location.href);
 const [{geometry,relativeGuidance},{eligibleObservation,createReference,stableLabel},{createHeadingFilter},{createEventClock}]=await Promise.all([
   import(new URL('tools/satnav/orientation/orient17a-v9212-navigation.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9212-heading.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-heading-filter.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9214-event-clock.mjs',root))]);
 const {createHeadingDisplay}=await import(new URL('tools/satnav/orientation/heading-display-testcode06h.mjs',root));
 let mounted=false;
 function mount(){
  const panel=document.getElementById('satnav-compact'),api=panel?.satnavSurvey;
  if(mounted||!api)return;mounted=true;
  const controls=document.createElement('section');controls.id='field-compass';
  controls.innerHTML='<div class="cc001-nav-selector" role="group" aria-label="SatNav tools"><button id="cc001-route-select" type="button">Route</button><button id="field-compass-toggle" type="button" aria-pressed="false" aria-expanded="false" aria-controls="orient17a-direction">Compass</button></div><div id="field-compass-reading" role="status"></div>';
  panel.prepend(controls);
  const card=document.createElement('section');card.id='orient17a-direction';card.hidden=true;card.setAttribute('aria-label','Manual orientation');
  const marks=Array.from({length:36},(_,i)=>'<line x1="60" y1="6" x2="60" y2="'+(i%3===0?12:9)+'" transform="rotate('+(i*10)+' 60 60)"/>').join('');
  card.innerHTML='<div class="cc001-compass-head"><strong>Compass</strong><button id="cc001-compass-close" type="button" aria-label="Close compass">×</button></div><svg id="orient17a-dial" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="57" fill="#081820" stroke="#367078"/><g id="orient17a-rose" hidden stroke="#b6d4d6">'+marks+'<g stroke="none" fill="#e4f7f7" font-size="10" font-weight="bold" text-anchor="middle"><text x="60" y="24" fill="#ff8787">N</text><text x="99" y="64">E</text><text x="60" y="102">S</text><text x="21" y="64">W</text></g></g><path d="M56 1H64L60 9Z" fill="#e4f7f7"/><g id="orient17a-arrow" hidden><path fill="#43df95" d="M60 27 74 64 65 59 65 88 55 88 55 59 46 64Z"/></g><circle cx="60" cy="60" r="2" fill="#e4f7f7"/></svg><strong id="orient17a-label" role="status">Direction uncertain</strong><div id="orient17a-distance"></div><small id="orient17a-reason"></small>';
  const css=document.createElement('style');css.id='cc001-circular-steering-style';css.textContent=`
   #field-compass .cc001-nav-selector{display:grid;grid-template-columns:1fr 1fr;gap:4px}
   #field-compass-reading{font-size:11px;overflow-wrap:anywhere}
   #orient17a-direction{position:fixed;z-index:10032;right:max(8px,env(safe-area-inset-right,0px));top:max(72px,calc(env(safe-area-inset-top,0px) + 60px),calc(var(--gridatlas-menu-bar-clear,0px) + 4px));width:min(152px,40vw);max-height:calc(100dvh - 84px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));box-sizing:border-box;overflow:auto;padding:6px;border:1px solid #367078;border-radius:9px;background:#081820ed;color:#e4f7f7;display:flex;flex-direction:column;align-items:center;gap:3px;text-align:center;font:12px/1.25 system-ui;pointer-events:none}
   #orient17a-direction[hidden],#orient17a-rose[hidden],#orient17a-arrow[hidden]{display:none!important}
   #orient17a-dial{width:100%;height:auto;max-width:120px;max-height:34dvh;flex-shrink:0}
   .cc001-compass-head{display:flex;width:100%;align-items:center;justify-content:space-between;text-align:left}
   #cc001-compass-close{pointer-events:auto;min-width:44px;min-height:44px;padding:0;background:#081820;color:#e4f7f7;border:1px solid #367078;border-radius:6px;font:22px system-ui;cursor:pointer;touch-action:manipulation}
   #cc001-compass-close:focus-visible{outline:2px solid white}
   #orient17a-reason{display:block;color:#b6d4d6;font-size:10px;overflow-wrap:anywhere}
   body:has(#gridatlas-menu-bar .gm-open) #orient17a-direction{visibility:hidden}
   @media(max-height:440px){#orient17a-direction{width:min(130px,32vw);top:max(56px,calc(env(safe-area-inset-top,0px) + 48px),calc(var(--gridatlas-menu-bar-clear,0px) + 4px));max-height:calc(100dvh - 68px - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px))}#orient17a-dial{max-height:26dvh}}
  `;
  document.head.append(css);
  const toggle=controls.querySelector('#field-compass-toggle'),reading=controls.querySelector('#field-compass-reading'),arrow=card.querySelector('#orient17a-arrow'),rose=card.querySelector('#orient17a-rose'),label=card.querySelector('#orient17a-label'),distance=card.querySelector('#orient17a-distance'),reason=card.querySelector('small');
  let state='stopped',epoch=0,handler=null,raw=null,frame=null,expanded=false;
  const filter=createHeadingFilter(),reference=createReference(),eventClock=createEventClock(),display=createHeadingDisplay();let priorLabel=null;
  const resetHeading=()=>{filter.reset();reference.reset();priorLabel=null;raw=null;};
  const screenAngle=()=>window.screen.orientation?.angle??window.orientation??0;
  function attach(){const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;if(card.parentElement!==host)host.append(card);}
  function render(){
   attach();const mode=document.getElementById('satnav-walk-mode');
   const active=mode?.value==='direct'&&api.isTracking()&&document.getElementById('satnav-walk-stop')?.hidden===false;
   card.hidden=!expanded||document.hidden;
   toggle.setAttribute('aria-expanded',String(expanded));
   const target=active?panel.satnavOrientationTarget:null;
   const fix=api.getFix(),now=Date.now();
   const metrics=geometry(fix,target,now);
   let trueHeading=null;
   if(state==='active'&&raw&&raw.frame===screenAngle()&&now-raw.timestampMs<=3000&&!document.hidden){
    trueHeading=reference.resolve(raw,fix,now);
   }
   if(raw&&(now-raw.timestampMs>3000||!fix||(active&&!Number.isFinite(metrics.distanceM))))resetHeading();
   const guide=relativeGuidance(metrics,trueHeading,now);
   // Render the measured magnetic rose independently of the stricter true turn arrow.
   const shown=display.read(now,screenAngle());
   const hasHeading=Number.isFinite(shown);
   rose.toggleAttribute('hidden',!hasHeading);
   if(hasHeading)rose.setAttribute('transform','rotate('+(-shown)+' 60 60)');else rose.removeAttribute('transform');
   const showArrow=active&&!card.hidden&&Number.isFinite(guide.relativeDeg);
   arrow.toggleAttribute('hidden',!showArrow);
   if(showArrow)arrow.setAttribute('transform','rotate('+guide.relativeDeg+' 60 60)');else arrow.removeAttribute('transform');
   priorLabel=stableLabel(guide,priorLabel);label.textContent=!active?'Select direct guidance':priorLabel;
   distance.textContent=Number.isFinite(guide.distanceM)?(guide.distanceM<1000?Math.round(guide.distanceM)+' m':(guide.distanceM/1000).toFixed(2)+' km')+' straight line':'';
   reason.textContent=!active?(state==='denied'?'Compass permission denied':state==='unsupported'||state==='unavailable'?'Compass unavailable':'Start manual orientation in SatNav'):(state==='denied'?'Compass permission denied':state==='unsupported'||state==='unavailable'?'Compass unavailable':guide.reason)||(trueHeading?.source?.altitudeAssumed?'Altitude assumed · compass not independently cross-checked':'Compass not independently cross-checked');
   if(state==='active')reading.textContent=raw&&now-raw.timestampMs<=3000?'Compass reading · '+(trueHeading?'true reference':'reference unverified'):'Waiting for fresh compass';
  }
  function invalidate(){display.reset();resetHeading();frame=screenAngle();eventClock.reset();render();}
  function stop(status='stopped'){epoch++;if(handler){window.removeEventListener('deviceorientation',handler);window.removeEventListener('deviceorientationabsolute',handler);}handler=null;display.reset();resetHeading();state=status;toggle.setAttribute('aria-pressed','false');reading.textContent='Compass '+status;render();}
  function closeCompass(){expanded=false;stop();toggle.focus({preventScroll:true});}
  card.querySelector('#cc001-compass-close').onclick=()=>{closeCompass();document.getElementById('satnav-toggle')?.focus({preventScroll:true});};
  controls.querySelector('#cc001-route-select').onclick=()=>{expanded=false;stop();panel.querySelector('#satnav-from')?.focus({preventScroll:true});};
  toggle.onclick=async()=>{
   if(expanded){closeCompass();return;}
   expanded=true;
   const satnav=document.getElementById('satnav-toggle');
   if(satnav?.getAttribute('aria-expanded')==='true')satnav.click();
   render();
   const sensor=window.DeviceOrientationEvent;
   if(!window.isSecureContext||!sensor){stop('unsupported');return;}
   state='pending';reading.textContent='Compass permission pending';const own=++epoch;render();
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
     if(empty||event.webkitCompassHeading==null&&event.webkitCompassAccuracy==null){render();return;}
     const t=eventClock.stamp(event);
     if(t===null)return;
     const obs=eligibleObservation(event,frame,t);
     display.push(obs);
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
  document.addEventListener('visibilitychange',()=>{if(document.hidden){expanded=false;stop('suspended');}else render();});
  document.addEventListener('fullscreenchange',render);document.addEventListener('webkitfullscreenchange',render);
  let timer=setInterval(render,250);window.addEventListener('pagehide',()=>{expanded=false;clearInterval(timer);stop('suspended');});
  window.addEventListener('pageshow',event=>{if(event.persisted){clearInterval(timer);timer=setInterval(render,250);render();}});
  render();
 }
 document.addEventListener('satnav:ready',mount);mount();
}().catch(error=>console.error('ORIENT17A compass failed',error));
