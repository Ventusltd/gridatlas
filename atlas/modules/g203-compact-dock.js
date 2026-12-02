/* G203-01: layout only; retain the original nodes, listeners and state. */
(function installCompactDock() {
  'use strict';
  const D=document, W=window, root=D.documentElement;
  if (D.getElementById('g203-compact-dock-style')) return;
  const style=D.createElement('style');
  style.id='g203-compact-dock-style';
  style.textContent=`
    html[data-g203-compact-dock]{
      --g203-w:clamp(44px,calc((var(--g203-map-width,100vw) - 28px)/4),68px);
      --g203-step:calc(var(--g203-w) + 4px);
      --g203-dock-clearance:56px;
      --g203-right:max(calc(var(--g203-map-right,0px) + 8px),calc(env(safe-area-inset-right,0px) + 8px));
      --g203-x:max(calc(var(--g203-map-left,0px) + 8px),calc(env(safe-area-inset-left,0px) + 8px));
      --g203-y:max(calc(var(--g203-map-bottom,0px) + 8px),calc(env(safe-area-inset-bottom,0px) + 8px));
    }
    html[data-g203-compact-dock] #gridatlas-mobile-tray{display:contents!important}
    html[data-g203-compact-dock] :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button){
      position:fixed!important;top:auto!important;right:auto!important;
      bottom:var(--g203-y)!important;left:var(--g203-x)!important;
      z-index:10031!important;box-sizing:border-box!important;
      width:var(--g203-w)!important;min-width:0!important;max-width:none!important;
      height:44px!important;min-height:44px!important;padding:0 3px!important;
      font:600 11px/1 system-ui,sans-serif!important;white-space:nowrap;
      touch-action:manipulation;pointer-events:auto!important;
    }
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(2){left:calc(var(--g203-x) + var(--g203-step))!important}
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(3){left:calc(var(--g203-x) + var(--g203-step)*2)!important}
    html[data-g203-compact-dock] #gridatlas-dash-toggle{left:calc(var(--g203-x) + var(--g203-step)*3)!important}
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(1),
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(4),
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(5){
      left:auto!important;bottom:calc(var(--g203-y) + 48px)!important;
      right:var(--g203-right)!important;
    }
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(1){right:calc(var(--g203-right) + var(--g203-step)*2)!important}
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(4){right:calc(var(--g203-right) + var(--g203-step))!important}
    html[data-g203-compact-dock] :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button:nth-child(2),#gridatlas-mobile-tray>button:nth-child(3)){font-size:0!important}
    html[data-g203-compact-dock] :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button:nth-child(2),#gridatlas-mobile-tray>button:nth-child(3))::after{font:600 11px/1 system-ui,sans-serif}
    html[data-g203-compact-dock] #satnav-toggle::after{content:'SATNAV'}
    html[data-g203-compact-dock] #satnav-toggle[aria-expanded=true]::after{content:'SATNAV ▴'}
    html[data-g203-compact-dock] #satnav-toggle[aria-label*="GPS active"]::after{content:'SATNAV •'}
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(2)::after{content:'GRID'}
    html[data-g203-compact-dock] #gridatlas-mobile-tray>button:nth-child(3)::after{content:'SUBS'}
    html[data-g203-compact-dock] #gridatlas-dash-toggle::after{content:'LAYERS'}
    html[data-g203-compact-dock] #satnav-access{bottom:calc(var(--g203-y) + 48px)!important;max-width:max(70px,calc(var(--g203-map-width,100vw) - var(--g203-step)*3 - 24px))!important}
  `;
  D.head.append(style);
  root.setAttribute('data-g203-compact-dock','');
  let observed=null, frame=0;
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedule):null;
  function schedule(){if(!frame)frame=W.requestAnimationFrame(layout);}
  function layout(){
    frame=0;
    const map=W.__GRIDATLAS_V9_MAP__?.getContainer?.()||D.getElementById('map-container');
    if(map!==observed){observer?.disconnect();observed=map;if(map)observer?.observe(map);}
    const bounds=map?.getBoundingClientRect();
    const width=W.innerWidth,height=W.innerHeight;
    const left=Math.max(0,Math.min(width,bounds?.left??0));
    const right=Math.max(left,Math.min(width,bounds?.right??width));
    const bottom=Math.max(0,Math.min(height,bounds?.bottom??height));
    root.style.setProperty('--g203-map-left',left+'px');
    root.style.setProperty('--g203-map-right',Math.max(0,width-right)+'px');
    root.style.setProperty('--g203-map-width',Math.max(0,right-left)+'px');
    root.style.setProperty('--g203-map-bottom',Math.max(0,height-bottom)+'px');
    const layers=D.getElementById('gridatlas-dash-toggle');
    const host=D.fullscreenElement||D.webkitFullscreenElement||D.body;
    if(layers&&host&&layers.parentElement!==host)host.appendChild(layers);
    // The companion rescue derivative yields positional ownership to this dock.
    if(layers)for(const prop of ['position','top','bottom','right','left','z-index','pointer-events','touch-action','min-height']){
      if(layers.style.getPropertyPriority(prop)==='important')layers.style.removeProperty(prop);
    }
  }
  const events=['resize','orientationchange','scroll','pageshow'];
  const docEvents=['DOMContentLoaded','satnav:ready','fullscreenchange','webkitfullscreenchange'];
  for(const name of events)W.addEventListener(name,schedule,{passive:true});
  for(const name of docEvents)D.addEventListener(name,schedule);
  W.addEventListener('pagehide',event=>{
    if(event.persisted)return;
    observer?.disconnect();
    if(frame)W.cancelAnimationFrame(frame);
    for(const name of events)W.removeEventListener(name,schedule);
    for(const name of docEvents)D.removeEventListener(name,schedule);
  },{once:true});
  schedule();
}());
