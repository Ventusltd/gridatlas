// SPDX-License-Identifier: Apache-2.0
import {createMotion} from './cc001-motion.mjs';
import {mountControlsDock} from './cc001-controls-dock-testcode05c.mjs';
import {mountInstrumentPresentation} from './cc001-instrument-presentation-testcode04i.mjs';

const $=id=>document.getElementById(id);
const gps=createMotion(),camera=createMotion(true);
const preference='gridatlas.speed.unit';
const units=['km/h','mph','m/s'];
const factors={'km/h':3.6,mph:3600/1609.344,'m/s':1};
let unit='km/h',preferred=null;
try{const stored=localStorage.getItem(preference);if(units.includes(stored))preferred=stored;}catch{}
const nextUnit=()=>units[(units.indexOf(unit)+1)%units.length];
const icon=path=>'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+path+'</svg>';

function mount(){
  const panel=$('satnav-compact'),api=panel?.satnavSurvey,mode=$('satnav-walk-mode');
  const selector=panel?.querySelector('.cc001-nav-selector');
  if(!api||!selector||!mode||!api.getMap())return false;
  const map=api.getMap();
  selector.insertAdjacentHTML('beforeend',`
    <button id="speed-toggle" type="button" aria-controls="speed-card" aria-expanded="false">Speedometer</button>
    <button type="button" id="speed-walking">${icon('<circle cx="14" cy="4" r="2"/><path d="M5 12l2-3 5-2 2 4 5 2M12 8l-2 6 5 3 2 5M10 14l-2 5-4 3"/>')}Walking</button>
    <button type="button" id="speed-driving">${icon('<path d="M3 17V11L6 5h12l3 6v6ZM3 11h18M5 17v3h2v-3m10 0v3h2v-3M6 14h2m8 0h2"/>')}Driving</button>
    <button type="button" id="speed-drone" aria-pressed="false">Drone · simulated</button>`);
  const marks=Array.from({length:41},(_,i)=>
    '<path transform="rotate('+(-125+6.25*i)+' 80 80)" d="M80 13V'+(i%5?18:23)+'" stroke-width="'+(i%5?1.4:2.6)+'" stroke="'+(i>=36?'#ff946b':i%5?'#79a8ad':'#eaffff')+'"/>').join('');
  const card=document.createElement('section');
  card.id='speed-card';card.hidden=true;card.setAttribute('aria-label','Speedometer');
  card.innerHTML=`<div><strong>Speedometer</strong><button type="button" aria-label="Close speedometer" id="speed-close">×</button></div>
    <button type="button" id="speed-face">
      <svg viewBox="0 0 160 160" aria-hidden="true">
        <defs><radialGradient id="speed-glass" cy=".35"><stop stop-color="#15363f"/><stop offset="1" stop-color="#061219"/></radialGradient></defs>
        <circle cx="80" cy="80" r="77" fill="url(#speed-glass)" stroke="#51858d" stroke-width="2"/>
        <circle cx="80" cy="80" r="71" fill="none" stroke="#183d46" stroke-width="2"/>
        ${marks}
        <g id="speed-needle"><path d="M80 9L86 46 80 53 74 46Z" fill="#ff8658"/><path d="M80 12V47" stroke="#ffe2c4" stroke-width="1.5"/></g>
        <g text-anchor="middle" fill="#c6e4e6" font-size="11"><text x="34" y="126">0</text><text x="126" y="126" id="speed-max"></text></g>
      </svg>
      <span id="speed-value">—</span><span id="speed-unit"></span>
    </button><small id="speed-status"></small><button type="button" id="speed-unit-picker" class="instrument-unit" aria-label="Change speed units">Units</button>`;
  document.body.append(card);
  const css=document.createElement('style');
  css.textContent=`
    #satnav-compact .cc001-nav-selector{grid-template-columns:repeat(2,minmax(0,1fr))}
    #satnav-compact .cc001-nav-selector button{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:2px;min-height:44px}
    #speed-toggle,#speed-drone{grid-column:span 2}
    #speed-card{position:fixed;z-index:10032;right:max(8px,env(safe-area-inset-right));width:min(152px,44vw);box-sizing:border-box;
      background:#081820f5;border:1px solid #477881;border-radius:12px;padding:4px 6px 9px;
      color:#e4f7f7;font:600 12px/1.2 system-ui,sans-serif;text-align:center;box-shadow:0 3px 14px #0005}
    #speed-card>div{display:flex;align-items:center;justify-content:space-between;padding-left:4px}
    #speed-card button{display:block;color:inherit;background:none;border:0;padding:0;cursor:pointer;touch-action:manipulation}
    #speed-card button:focus-visible{outline:2px solid #65f8fc;border-radius:6px}
    #speed-card #speed-close{font:22px system-ui;min-width:40px;height:42px}
    #speed-face{position:relative;width:100%;aspect-ratio:1;font-family:inherit}
    #speed-face svg{display:block;width:100%;height:auto}
    #speed-needle{transform-origin:80px 80px;transition:transform .35s ease-out}
    @media(prefers-reduced-motion:reduce){#speed-needle{transition:none}}
    #speed-face span{position:absolute;left:0;width:100%;font-variant-numeric:tabular-nums}
    #speed-value{top:36%;font-size:min(34px,9vw);line-height:1;font-weight:750;color:white;letter-spacing:-.04em}
    #speed-unit{top:64%;font-size:14px;font-weight:650;color:#68edf1}
    #speed-status{display:block;margin-top:3px;font-size:11px;color:#b9d8de}
    #speed-unit-hint{display:block;color:#b9d8de;font-size:9px;margin-top:4px}
    #speed-card[data-sim=true] small{color:#ffd39e}
    body:has(#gridatlas-menu-bar .gm-open) #speed-card,body:has(#satnav-compact:not([hidden])) #speed-card,
    body:has(.maplibregl-popup) #speed-card,body:has(.maplibregl-popup) #orient17a-direction{visibility:hidden}
    @media(max-height:480px){#speed-card{width:120px;padding:2px}#speed-value{font-size:26px}#speed-card #speed-close{height:32px;min-width:28px}}
  `;
  document.head.append(css);
  let drone=false,travel='walking',timer;
  const toggle=$('speed-toggle'),face=$('speed-face');
  function layout(){
    const host=document.fullscreenElement||document.webkitFullscreenElement||document.body;
    if(card.parentElement!==host)host.append(card);
    const compass=$('orient17a-direction');
    const top=Math.max(8,...['search-input','search-btn','gridatlas-menu-bar'].map(id=>($(id)?.getBoundingClientRect().bottom||0)+8));
    if(compass)compass.style.top=top+'px';
    card.style.top=top+'px';
    card.style.marginRight=(compass&&!compass.hidden?compass.offsetWidth+6:0)+'px';
  }
  function observation(){
    const m=drone?camera.read():gps.read();
    return m?{...m,mode:drone?'drone':travel}:null;
  }
  function draw(){
    const speed=observation()?.speed??null;
    unit=preferred??(drone?'km/h':mode.value==='walking'?'m/s':mode.value==='driving'?'mph':'km/h');
    const displayed=speed===null?null:speed*factors[unit];
    const value=displayed===null?'—':displayed.toFixed(Math.round(displayed*10)<100?1:0);
    // The scale changes units, not physical range or needle angle.
    const maxMps=!drone&&mode.value!=='driving'
      ? ((speed??0)<=20/3.6?20:(speed??0)<=40/3.6?40:80)/3.6
      : 400/3.6;
    const max=maxMps*factors[unit];
    $('speed-max').textContent=Math.abs(max-Math.round(max))<1e-8?String(Math.round(max)):max.toFixed(1);
    $('speed-value').textContent=value;
    $('speed-unit').textContent=unit;
    $('speed-needle').style.visibility=speed===null?'hidden':'visible';
    $('speed-needle').style.transform='rotate('+(-125+250*Math.min(1,(speed??0)/maxMps))+'deg)';
    card.dataset.sim=String(drone);
    const status=drone?'Drone · simulated':speed===null?'Waiting for GPS':speed===0?'Stationary':mode.value==='driving'?'Driving':mode.value==='walking'?'On foot':'GPS speed';
    $('speed-status').textContent=status;
    face.setAttribute('aria-label','Speedometer, '+status+', '+(speed===null?'unknown':value+' '+unit)+'. Expand speedometer');
    layout();
  }
  function setDrone(enabled){
    drone=enabled;camera.reset();
    panel.dataset.simulating=String(enabled);
    $('speed-drone').setAttribute('aria-pressed',String(enabled));
    if(enabled)sampleCamera();
    sync();
  }
  function sync(){
    if(['walking','driving'].includes(mode.value))travel=mode.value;
    for(const id of ['walking','driving'])$('speed-'+id).setAttribute('aria-pressed',String(!drone&&mode.value===id));
    draw();
  }
  function sampleCamera(){
    const p=map.getCenter();
    camera.update({longitude:p.lng,latitude:p.lat,timestampMs:Date.now(),accuracyM:0});
  }
  function open(enabled){
    card.hidden=!enabled;
    toggle.setAttribute('aria-expanded',String(enabled));
    if(enabled){
      if(!drone&&!api.isTracking())$('satnav-location').click();
      api.setPanelOpen(false);
      draw();
    }
  }
  for(const id of ['walking','driving'])$('speed-'+id).onclick=()=>{
    if(drone)setDrone(false);
    if(mode.value===id)return;
    const active=!$('satnav-walk-stop').hidden;
    mode.value=id;
    mode.dispatchEvent(new Event('change',{bubbles:true}));
    if(active&&!$('satnav-walk-start').disabled)$('satnav-walk-start').click();
  };
  mode.addEventListener('change',()=>setDrone(false));
  $('speed-drone').onclick=()=>{setDrone(!drone);open(true);};
  toggle.onclick=()=>open(card.hidden);
  $('speed-close').onclick=()=>{open(false);$('satnav-toggle').focus({preventScroll:true});};
  const unitPicker=$('speed-unit-picker');
  unitPicker.onclick=()=>{preferred=nextUnit();try{localStorage.setItem(preference,preferred);}catch{}draw();};
  mountInstrumentPresentation(card,$('orient17a-direction'),unitPicker,face);
  mountControlsDock();
  panel.addEventListener('satnav:fix',event=>{gps.update(event.detail);draw();});
  panel.satnavMotion=Object.freeze({observation});
  const observer=new MutationObserver(layout);
  observer.observe($('orient17a-direction'),{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('resize',layout);
  document.addEventListener('visibilitychange',()=>{camera.reset();gps.reset();draw();});
  function start(){
    clearInterval(timer);
    timer=setInterval(()=>{
      if(document.hidden)return;
      if(drone)sampleCamera();
      if(!card.hidden)draw();
    },500);
  }
  window.addEventListener('pagehide',()=>clearInterval(timer));
  window.addEventListener('pageshow',start);
  gps.update(api.getFix());sync();start();
  return true;
}
if(!mount()){const wait=setInterval(()=>{if(mount())clearInterval(wait);},150);}
