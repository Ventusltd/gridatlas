/* CC001-COMPASS-02: classic floating compass; ORIENT-17A mathematics unchanged.
 * No new map, GPS watch or camera writer. Local WMM2025 reference with strict acquisition gates. */
void async function(){
 const root=new URL('../../../',location.href);
 const [{geometry,relativeGuidance},{eligibleObservation,createReference,stableLabel},{createHeadingFilter},{createEventClock}]=await Promise.all([
   import(new URL('tools/satnav/orientation/orient17a-v9212-navigation.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9212-heading.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-heading-filter.mjs',root)),
   import(new URL('tools/satnav/orientation/orient17a-v9214-event-clock.mjs',root))]);
 let mounted=false;
 function mount(){
  const panel=document.getElementById('satnav-compact'),api=panel?.satnavSurvey;
  if(mounted||!api)return;mounted=true;
  const controls=document.createElement('section');controls.id='field-compass';
  controls.innerHTML='<div class="cc001-nav-selector" role="group" aria-label="SatNav tools"><button id="cc001-route-select" type="button">Route</button><button id="field-compass-toggle" type="button" aria-pressed="false" aria-expanded="false" aria-controls="orient17a-direction">Compass</button></div><div id="field-compass-reading" role="status"></div>';
  panel.prepend(controls);
  const card=document.createElement('section');card.id='orient17a-direction';card.hidden=true;card.setAttribute('aria-label','Manual orientation');
  const marks=Array.from({length:60},(_,i)=>'<line x1="60" y1="5" x2="60" y2="'+(i%5===0?12:8)+'" transform="rotate('+(i*6)+' 60 60)" stroke-width="'+(i%5===0?1.2:.6)+'"/>').join('');
  card.innerHTML='<svg id="orient17a-dial" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="58.5" fill="#faf9f4" stroke="#676b70" stroke-width="1.5"/><circle cx="60" cy="60" r="54" fill="none" stroke="#a9a7a1" stroke-width=".5"/><g id="orient17a-rose" hidden stroke="#6a7074">'+marks+'<g stroke="none" fill="#303942" font-size="9" font-weight="bold" text-anchor="middle"><text x="60" y="24" fill="#b3262e">N</text><text x="99" y="63">E</text><text x="60" y="101">S</text><text x="21" y="63">W</text></g><path d="M60 5 55 15 60 13 65 15Z" fill="#b3262e" stroke="none"/></g><g id="orient17a-arrow" hidden><path d="M60 1 49 15 56 13 56 28 64 28 64 13 71 15Z" fill="#146aab" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></g><circle cx="60" cy="60" r="32" fill="#faf9f4" stroke="#d9d6ce" stroke-width=".5"/></svg><div class="cc001-compass-centre"><strong id="orient17a-label" role="status">Direction uncertain</strong><div id="orient17a-distance"></div><small class="cc001-access-note">Check access</small></div><small id="orient17a-reason" class="cc001-visually-hidden"></small><button id="cc001-compass-close" type="button" aria-label="Close compass"><span aria-hidden="true">×</span></button>';
  const css=document.createElement('style');css.id='cc001-classic-compass-style';css.textContent=
   '#field-compass .cc001-nav-selector{display:grid;grid-template-columns:1fr 1fr;gap:4px}'+
   '#field-compass-reading{font-size:11px;overflow-wrap:anywhere}'+
   '#orient17a-direction{position:fixed;z-index:10032;width:128px;height:128px;box-sizing:border-box;border:0;background:none;border-radius:50%;color:#252a30;pointer-events:none;font:12px/1.1 system-ui,sans-serif;text-align:center;isolation:isolate;filter:drop-shadow(0 2px 5px #0005)}'+
   '#orient17a-direction[hidden],#orient17a-rose[hidden],#orient17a-arrow[hidden]{display:none!important}'+
   '#orient17a-direction[data-layout-blocked]{visibility:hidden}'+
   '#orient17a-dial{display:block;position:absolute;inset:0;width:100%;height:100%;overflow:visible}'+
   '#orient17a-direction .cc001-compass-centre{position:absolute;inset:28%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;overflow:visible;pointer-events:none}'+
   '#orient17a-label{font-size:clamp(9px,2.65vw,12px);font-weight:750;line-height:1.05;text-transform:uppercase;max-width:100%;overflow-wrap:normal}'+
   '#orient17a-distance{font-size:12px;font-weight:700;white-space:nowrap;line-height:1}'+
   '#orient17a-distance .cc001-distance-suffix{display:block;font-size:8px;font-weight:500;line-height:1.1}'+
   '#orient17a-direction .cc001-access-note{font-size:8px;line-height:1;color:#5c5750;white-space:nowrap}'+
   '#orient17a-direction .cc001-visually-hidden{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}'+
   '#cc001-compass-close{position:absolute;left:-44px;top:0;pointer-events:auto;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;background:transparent;color:#20262d;display:grid;place-items:center;cursor:pointer;touch-action:manipulation}'+
   '#cc001-compass-close span{display:grid;place-items:center;width:19px;height:19px;border:1px solid #777;border-radius:50%;background:#faf9f4;font:16px/1 system-ui}'+
   '#cc001-compass-close:focus-visible{outline:2px solid #146aab;border-radius:50%}'+
   'body:has(#gridatlas-menu-bar .gm-open) #orient17a-direction{visibility:hidden}'+
   'html #satnav-compact{--g203-panel-top:max(8px,env(safe-area-inset-top,0px),var(--gridatlas-menu-bar-clear,8px),var(--satnav-measured-menu-bottom,8px),var(--cc001-address-bottom,8px))}';
  document.head.append(css);
  const toggle=controls.querySelector('#field-compass-toggle'),reading=controls.querySelector('#field-compass-reading'),arrow=card.querySelector('#orient17a-arrow'),rose=card.querySelector('#orient17a-rose'),label=card.querySelector('#orient17a-label'),distance=card.querySelector('#orient17a-distance'),reason=card.querySelector('#orient17a-reason');
  let state='stopped',epoch=0,handler=null,raw=null,frame=null,expanded=false;
  const filter=createHeadingFilter(),reference=createReference(),eventClock=createEventClock();let priorLabel=null;
  const resetHeading=()=>{filter.reset();reference.reset();priorLabel=null;raw=null;};
  const screenAngle=()=>window.screen.orientation?.angle??window.orientation??0;
  function attach(){const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;if(card.parentElement!==host)host.append(card);}
  // Measure only existing UI; never alter its ownership or sensor/navigation state.
  function visibleRect(el){
   if(!el?.getClientRects().length||getComputedStyle(el).visibility==='hidden')return null;
   const r=el.getBoundingClientRect();return r.width>0&&r.height>0?r:null;
  }
  const rects=selector=>Array.from(document.querySelectorAll(selector),visibleRect).filter(Boolean);
  const overlaps=(a,b)=>a.x<b.right+8&&a.x+a.width>b.left-8&&a.y<b.bottom+8&&a.y+a.height>b.top-8;
  function layout(){
   const header=rects('#search-input,#search-btn,#gridatlas-menu-bar');
   const top=Math.max(8,...header.map(r=>Math.ceil(r.bottom)+8));
   const topValue=top+'px';
   if(panel.style.getPropertyValue('--cc001-address-bottom')!==topValue)panel.style.setProperty('--cc001-address-bottom',topValue);
   // The existing responsive panel stylesheet may mount later; an inline custom
   // property is read by its top and max-height calculations on every render.
   const panelTop='max(8px,env(safe-area-inset-top,0px),var(--gridatlas-menu-bar-clear,8px),var(--satnav-measured-menu-bottom,8px),var(--cc001-address-bottom,8px))';
   if(panel.style.getPropertyValue('--g203-panel-top')!==panelTop)panel.style.setProperty('--g203-panel-top',panelTop);
   if(card.hidden)return;
   const vw=Math.min(innerWidth,window.visualViewport?.width??innerWidth),vh=Math.min(innerHeight,window.visualViewport?.height??innerHeight);
   const mapRect=visibleRect(document.getElementById('map'));
   const left=Math.max(8,mapRect?.left??0),right=Math.min(vw-8,mapRect?.right??vw-8);
   const bottom=Math.min(vh-8,mapRect?.bottom??vh-8);
   const obstacles=rects('#search-input,#search-btn,#search-results,#gridatlas-menu-bar,#g203-native-dock,#satnav-toggle,#satnav-compact,#satnav-access,.maplibregl-ctrl-top-right,.maplibregl-ctrl-top-left,.maplibregl-ctrl-bottom-right,.maplibregl-ctrl-bottom-left,.maplibregl-popup-content');
   const sizes=vh<=440?[112,104,96]:vw<=350?[116,112,104]:[128,120,112,104];
   let chosen=null;
   for(const size of sizes){
    const xs=[right-size,...obstacles.map(r=>Math.floor(r.left)-8-size)].filter(x=>x-44>=left&&x+size<=right);
    const ys=[Math.max(top,mapRect?.top??0),...obstacles.map(r=>Math.ceil(r.bottom)+8)].filter(y=>y>=top&&y+size<=bottom).sort((a,b)=>a-b);
    for(const y of ys){for(const x of xs.sort((a,b)=>b-a)){
     const face={x,y,width:size,height:size},close={x:x-44,y,width:44,height:44};
     if(!obstacles.some(r=>overlaps(face,r)||overlaps(close,r))){chosen={x,y,size};break;}
    }if(chosen)break;}
    if(chosen)break;
   }
   card.toggleAttribute('data-layout-blocked',!chosen);
   if(chosen){const {x,y,size}=chosen;for(const [k,v] of Object.entries({left:x+'px',top:y+'px',width:size+'px',height:size+'px'}))if(card.style[k]!==v)card.style[k]=v;}
  }
  function render(){
   attach();const mode=document.getElementById('satnav-walk-mode');
   const active=mode?.value==='direct'&&api.isTracking()&&document.getElementById('satnav-walk-stop')?.hidden===false;
   card.hidden=!expanded||document.hidden;
   toggle.setAttribute('aria-expanded',String(expanded));
   const target=active?panel.satnavOrientationTarget:null;
   layout();
   const fix=api.getFix(),now=Date.now();
   const metrics=geometry(fix,target,now);
   let trueHeading=null;
   if(state==='active'&&raw&&raw.frame===screenAngle()&&now-raw.timestampMs<=3000&&!document.hidden){
    trueHeading=reference.resolve(raw,fix,now);
   }
   if(raw&&(now-raw.timestampMs>3000||!fix||(active&&!Number.isFinite(metrics.distanceM))))resetHeading();
   const guide=relativeGuidance(metrics,trueHeading,now);
   const hasHeading=Number.isFinite(trueHeading?.degrees)&&trueHeading.accuracyDeg<=25;
   rose.toggleAttribute('hidden',!hasHeading);
   if(hasHeading)rose.setAttribute('transform','rotate('+(-trueHeading.degrees)+' 60 60)');else rose.removeAttribute('transform');
   const showArrow=active&&!card.hidden&&Number.isFinite(guide.relativeDeg);
   arrow.toggleAttribute('hidden',!showArrow);
   if(showArrow)arrow.setAttribute('transform','rotate('+guide.relativeDeg+' 60 60)');else arrow.removeAttribute('transform');
   priorLabel=stableLabel(guide,priorLabel);label.textContent=!active?'Select direct guidance':priorLabel;
   const formatted=Number.isFinite(guide.distanceM)?(guide.distanceM<1000?Math.round(guide.distanceM)+' m':(guide.distanceM/1000).toFixed(2)+' km'):'';
   const distanceText=formatted?formatted+' straight line':'';
   if(distance.textContent!==distanceText){
    distance.replaceChildren();
    if(formatted){const suffix=document.createElement('span');suffix.className='cc001-distance-suffix';suffix.textContent=' straight line';distance.append(formatted,suffix);}
   }
   reason.textContent=!active?(state==='denied'?'Compass permission denied':state==='unsupported'||state==='unavailable'?'Compass unavailable':'Start manual orientation in SatNav'):(state==='denied'?'Compass permission denied':state==='unsupported'||state==='unavailable'?'Compass unavailable':guide.reason)||(trueHeading?.source?.altitudeAssumed?'Altitude assumed · compass not independently cross-checked':'Compass not independently cross-checked');
   card.title=reason.textContent+' · Straight-line guidance; check access';
   if(state==='active')reading.textContent=raw&&now-raw.timestampMs<=3000?'Compass reading · '+(trueHeading?'true reference':'reference unverified'):'Waiting for fresh compass';
  }
  function invalidate(){resetHeading();frame=screenAngle();eventClock.reset();render();}
  function stop(status='stopped'){epoch++;if(handler){window.removeEventListener('deviceorientation',handler);window.removeEventListener('deviceorientationabsolute',handler);}handler=null;resetHeading();state=status;toggle.setAttribute('aria-pressed','false');reading.textContent='Compass '+status;render();}
  function closeCompass(){expanded=false;stop();document.getElementById('satnav-toggle')?.focus({preventScroll:true});}
  card.querySelector('#cc001-compass-close').onclick=()=>{closeCompass();document.getElementById('satnav-toggle')?.focus({preventScroll:true});};
  controls.querySelector('#cc001-route-select').onclick=()=>{expanded=false;stop();panel.querySelector('#satnav-from')?.focus({preventScroll:true});};
  toggle.onclick=async()=>{
   if(expanded){closeCompass();return;}
   expanded=true;
   if(api.isPanelOpen())api.setPanelOpen(false);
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
  window.addEventListener('resize',render);
  window.visualViewport?.addEventListener('resize',render);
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
