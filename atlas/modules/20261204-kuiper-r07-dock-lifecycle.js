/* G203-01: one native layout owner; original controls and listeners retained. */
(function(){
 'use strict';
 const D=document,W=window,R=D.documentElement;
 if(D.getElementById('g203-native-dock-style'))return;
 const css=D.createElement('style');css.id='g203-native-dock-style';
 css.textContent=`
 #g203-native-dock{position:fixed!important;left:max(8px,env(safe-area-inset-left,0px))!important;bottom:max(8px,env(safe-area-inset-bottom,0px))!important;top:auto!important;right:auto!important;z-index:10031!important;display:grid!important;grid-template-columns:repeat(4,minmax(44px,1fr));grid-template-rows:44px 44px;gap:4px;width:min(284px,calc(100vw - 16px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)));pointer-events:none}
 #g203-native-dock #gridatlas-mobile-tray{display:contents!important;position:static!important}
 #g203-native-dock :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button){position:static!important;inset:auto!important;float:none!important;transform:none!important;margin:0!important;box-sizing:border-box!important;width:100%!important;min-width:44px!important;max-width:none!important;height:44px!important;min-height:44px!important;padding:0 3px!important;font:600 11px/1 system-ui,sans-serif!important;white-space:nowrap;pointer-events:auto!important;touch-action:manipulation}
 #g203-native-dock #satnav-toggle{grid-area:2/1}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(2){grid-area:2/2}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(3){grid-area:2/3}
 #g203-native-dock #gridatlas-dash-toggle{grid-area:2/4}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(1){grid-area:1/1}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(4){grid-area:1/2}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(5){grid-area:1/3}
 #g203-native-dock :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button:nth-child(2),#gridatlas-mobile-tray>button:nth-child(3)){font-size:0!important}
 #g203-native-dock :is(#satnav-toggle,#gridatlas-dash-toggle,#gridatlas-mobile-tray>button:nth-child(2),#gridatlas-mobile-tray>button:nth-child(3))::after{font:600 11px/1 system-ui,sans-serif}
 #g203-native-dock #satnav-toggle::after{content:'SATNAV'}
 #g203-native-dock #satnav-toggle[aria-expanded=true]::after{content:'SATNAV ▴'}
 #g203-native-dock #satnav-toggle[aria-label*="GPS active"]::after{content:'SATNAV •'}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(2)::after{content:'GRID'}
 #g203-native-dock #gridatlas-mobile-tray>button:nth-child(3)::after{content:'SUBS'}
 #g203-native-dock #gridatlas-dash-toggle{display:flex!important;align-items:center!important;justify-content:center!important;text-align:center!important;background:#081820ed!important;color:#e4f7f7!important;border:1px solid #367078!important;border-radius:6px!important;box-shadow:none!important;line-height:1!important;letter-spacing:normal!important}
 #g203-native-dock #gridatlas-dash-toggle>*{display:none!important}
 #g203-native-dock #gridatlas-dash-toggle::before{content:none!important}
 #g203-native-dock #gridatlas-dash-toggle::after{content:'LAYERS';display:block!important;position:static!important;margin:0!important;color:inherit!important;font:600 11px/1 system-ui,sans-serif!important}
 #g203-native-dock #gridatlas-dash-toggle:focus-visible{outline:2px solid white!important;outline-offset:2px}
 html[data-g203-compact-dock]{--g203-dock-clearance:104px}
 `;
 D.head.append(css);
 const dock=D.createElement('div');dock.id='g203-native-dock';dock.setAttribute('role','group');dock.setAttribute('aria-label','GridAtlas map controls');
 function mount(){
   const host=D.fullscreenElement||D.webkitFullscreenElement||D.body;
   const toggle=D.getElementById('satnav-toggle'),tray=D.getElementById('gridatlas-mobile-tray'),layers=D.getElementById('gridatlas-dash-toggle');
   if(!host||!toggle||!tray||!layers)return false;
   if(dock.parentElement!==host)host.append(dock);
   for(const el of [toggle,tray,layers])if(el.parentElement!==dock)dock.append(el);
   for(const key of ['position','top','bottom','right','left','z-index','pointer-events','touch-action','min-height'])if(layers.style.getPropertyPriority(key)==='important')layers.style.removeProperty(key);
   layers.hidden=false;R.setAttribute('data-g203-compact-dock','');return true;
 }
 let suspended=false;
 const ready=()=>{
   if(suspended)return;
   if(mount())observer.disconnect();
   else observer.observe(D.documentElement,{childList:true,subtree:true});
 };
 const observer=new MutationObserver(ready);
 ready();
 D.addEventListener('satnav:ready',ready);
 for(const event of ['fullscreenchange','webkitfullscreenchange'])D.addEventListener(event,ready);
 W.addEventListener('pageshow',()=>{suspended=false;ready()});
 W.addEventListener('pagehide',()=>{suspended=true;observer.disconnect()});
}());
