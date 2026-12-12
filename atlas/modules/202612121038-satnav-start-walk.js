/* ORIENT-17.2 regional candidate, no production promotion. Location and camera remain owned by the waypoint cartridge. */
void async function () {
  const root = new URL('../../../', location.href);
  const [{createDirectWalk,walkTargets}, compass, {createRouteFollower}, {mountGateControls}, {prepareGateJob}, {createRecovery}, {createRegionalProvider}, {regionalConfig}, {createSnapshotProvider, snapshot}] = await Promise.all([
    import(new URL('tools/satnav/walk/orient17a-v9212-direct.mjs',root)),
    import(new URL('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/nav/compass.mjs',root)),
    import(new URL('tools/satnav/line/route-follower.mjs',root)),
    import(new URL('tools/satnav/walk/gate/jobs/controls.mjs',root)),
    import(new URL('tools/satnav/walk/gate/jobs/plan.mjs',root)),
    import(new URL('tools/satnav/line/orient16-recovery-safe-rn16.mjs',root)),
    import(new URL('tools/satnav/regional/valhalla-provider.mjs',root)),
    import(new URL('tools/satnav/regional/regional-config.mjs',root)),
    import(new URL('tools/satnav/regional/vedic-snapshot-provider.mjs',root)),
  ]);
  let mounted = false;
  function mount() {
    const panel = document.getElementById('satnav-compact');
    const api = panel?.satnavSurvey;
    if (mounted || !api) return;
    mounted = true;
    const css = document.createElement('style');
    css.textContent = `
      #satnav-compact{--satnav-walk-top:max(env(safe-area-inset-top,0px),var(--gridatlas-menu-bar-clear,8px),var(--satnav-measured-menu-bottom,8px));top:var(--satnav-walk-top)!important;max-height:calc(100dvh - var(--satnav-walk-top) - 42px)!important}
      #gridatlas-menu-bar{z-index:10045!important}
      body:has(#gridatlas-menu-bar .gm-open) #satnav-compact{visibility:hidden}
      #satnav-compact #satnav-guide{display:none!important}
      #satnav-walk-actions{display:grid;grid-template-columns:1fr 1fr;gap:4px}
      #satnav-walk-actions select{min-height:44px;min-width:0;width:100%;border:1px solid #367078;border-radius:6px;background-color:#081820;color:#e4f7f7;font:inherit;color-scheme:dark;appearance:none;-webkit-appearance:none;padding-right:20px;background-image:url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2710%27 height=%276%27%3E%3Cpath fill=%27%23e4f7f7%27 d=%27M0 0h10L5 6z%27/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 6px center}
      #satnav-walk-actions [hidden]{display:none!important}
      #satnav-walk-actions #satnav-walk-start{border-color:#60d6d9}
      #satnav-walk-guidance{background:#081820ed;color:#b2faf7;margin:0;padding:4px 7px;border-radius:4px;font-size:12px;line-height:1.35}
      #satnav-walk-guidance:empty{display:none}
      #satnav-walk-source{background:#081820ed;padding:4px 7px;border-radius:4px;font-size:11px}
      #satnav-gate-actions{padding:3px 7px;background:#081820ed;color:#b2faf7}
      #satnav-gate-actions[hidden]{display:none}
      #satnav-gate-actions button{min-height:44px;padding:4px 8px}
      #satnav-gate-actions output:not(:empty){display:block;padding:4px 0}
      #satnav-compact .satnav-job-name{display:none}
      #satnav-compact .satnav-job-endpoint[aria-pressed=false] span{display:none}
      #satnav-compact .satnav-job-endpoint[aria-pressed=false] .satnav-job-name{display:inline-block;max-width:calc(100% - 46px);vertical-align:middle;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #satnav-gate-switch{margin:0;padding:4px 7px;background:#081820ed;color:#b2faf7;font-size:12px}
      #satnav-walk-source a{color:#8bf7f7}
    `;
    document.head.append(css);
    const row = document.createElement('div');
    row.id = 'satnav-walk-actions';
    row.innerHTML = '<select id="satnav-walk-mode" aria-label="Guidance mode"><option value="walking">Walking · distance prioritised</option><option value="driving">Driving</option><option value="direct" selected>Manual orientation</option><option value="mapped">Mapped footpath (legacy)</option></select><select id="satnav-route-objective" aria-label="Driving route objective" hidden><option value="shortest">Distance-prioritised road</option><option value="fastest">Engine-recommended (estimated)</option></select><button id="satnav-walk-start" type="button">Start guidance</button><button id="satnav-walk-stop" type="button" hidden>Stop guidance</button>';
    const message = document.createElement('p');
    message.id = 'satnav-walk-guidance';
    message.setAttribute('role','status');
    const sourceNote = document.createElement('details');
    sourceNote.id = 'satnav-walk-source';sourceNote.hidden = true;
    sourceNote.innerHTML = '<summary>Footpath source and restrictions</summary><span></span> <a target="_blank" rel="noopener">Council closures</a> · <a target="_blank" rel="noopener">Licence</a>';
    document.getElementById('satnav-to').after(row,message,sourceNote);
    const start = row.querySelector('#satnav-walk-start'), stop = row.querySelector('#satnav-walk-stop');
    const mode = row.querySelector('select');
    const objective = row.querySelector('#satnav-route-objective');
    const routed = () => ['walking','driving'].includes(mode.value);
    // Normal GridAtlas entry supports mapped walking on demand. Preserve explicit lab links.
    const parameters = new URLSearchParams(location.search);
    const pilot = parameters.get('routing-pilot');
    const crs = pilot === 'cc001' ? (parameters.get('cc001-crs') ?? 'EPSG:27700') : 'EPSG:27700';
    const national = (pilot === null || pilot === 'cc001') && ['EPSG:27700', 'EPSG:2157'].includes(crs);
    let cc001;
    const provider = national ? async request => {
      const {createCc001WalkingPilot} = await import(new URL('tools/satnav/regional/cc001-walking-pilot-segment-candidate.mjs',root));
      request.signal?.throwIfAborted();
      cc001 ??= createCc001WalkingPilot(crs);
      return cc001(request);
    } : pilot === 'oxford' ? createSnapshotProvider({maths:api.maths}) : null;
    const unsupported = () => mode.value !== 'direct' && !(routed() && provider && (!national || mode.value === 'walking'));
    const gps = panel.querySelector('#satnav-location'), stopGps = panel.querySelector('#satnav-stop');
    const choose = () => panel.querySelector('[data-loop]')?.getAttribute('aria-pressed') === 'true';
    const direct = createDirectWalk(api.maths,compass);
    const recovery = createRecovery({maths:api.maths,provider});
    let recoveryKey='', recoveryTimer=null, resumeAfter=-Infinity, routeDrawKey='';
    function resetRecovery(){recovery.stop();recoveryKey='';routeDrawKey='';if(recoveryTimer!==null){clearInterval(recoveryTimer);recoveryTimer=null;}}
    function manualRecovery(sample){
      const target=targets[0]?.coordinate;
      if(!target)return null;
      const identity=JSON.stringify(target);
      if(identity!==recoveryKey){recovery.setJourney({mode:'direct',target});recoveryKey=identity;recovery.start();}
      if(sample)recovery.ingest(sample);
      return recovery.tick().instruction;
    }
    const distance = m => m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(2) + ' km';
    const bearing = n => Math.round(n) % 360 + '° true';
    const lineId = 'satnav-active-walking-route';
    let active = false, stopped = false, targets = [], walkingOrigin = null;
    let routerPromise = null, key = '', request = 0, routeState = 'none', geometry = null, follow = null;
    let routeMap = null, drawn = null, arrived = false;

    // Only the built-in replay is temporary. A file the crew opens is their plan.
    const gateApi = {...api, replacePlan: points => api.replacePlan(points, {example: mode.value === 'gate'})};
    const gate = mountGateControls({api:gateApi, compass, message, start, mode, render, isActive:() => active});

    panel.openSatnavGateJob = doc => {
      const job = prepareGateJob(doc, api.maths, compass);
      if (active) stop.click();
      if (choose()) panel.querySelector('[data-loop]').click();
      stopped = false;
      walkingOrigin = null;
      arrived = false;
      direct.restart();
      gate.useJob(job);
      syncPlan();
      const {name, widthM} = job.plan.gate;
      return [name + ' · ' + widthM + ' m opening', job.plan.assetName, job.warning].filter(Boolean).join(' · ');
    };

    let observedMenu = null;
    function clearHeader() {
      const menu = document.getElementById('gridatlas-menu-bar');
      if (observedMenu !== menu) {
        if (observedMenu) menuSize?.unobserve(observedMenu);
        observedMenu = menu;
        if (menu) menuSize?.observe(menu);
      }
      const px = Math.ceil(menu?.getBoundingClientRect().bottom ?? 0) + 8;
      panel.style.setProperty('--satnav-measured-menu-bottom',px + 'px');
    }
    const menuSize = typeof ResizeObserver === 'function' ? new ResizeObserver(clearHeader) : null;
    clearHeader();
    // The existing GridAtlas bar can mount after the SatNav cartridge.
    if (!observedMenu) {
      const discovery = new MutationObserver(() => {clearHeader();if (observedMenu) discovery.disconnect();});
      discovery.observe(document.body,{subtree:true,childList:true});
    }
    window.addEventListener('resize',clearHeader);
    window.visualViewport?.addEventListener('resize',clearHeader);
    document.addEventListener('fullscreenchange',clearHeader);
    document.addEventListener('webkitfullscreenchange',clearHeader);
    panel.addEventListener('click', event => {
      const control = event.target.closest?.('button');
      if (control && ['satnav-from','satnav-to','satnav-add','satnav-replace'].includes(control.id)
          && control.getAttribute('aria-pressed') !== 'true') {
        const zoom = api.getMap()?.doubleClickZoom;
        // A deliberate toolbar selection interrupts the previous map tap pair.
        if (zoom?.isEnabled()) {zoom.disable();zoom.enable();}
      }
    },true);

    function draw() {
      if (!routeMap?.getLayer('l-sat')) return;
      let source = routeMap.getSource(lineId);
      const data = {type:'FeatureCollection',features:geometry ?
        [{type:'Feature',properties:{kind:routed()?'regional-route':'mapped-footpath'},geometry}] : []};
      if (!source) {routeMap.addSource(lineId,{type:'geojson',data});source = routeMap.getSource(lineId);}
      else if (drawn !== geometry) source.setData(data);
      if (!routeMap.getLayer(lineId)) routeMap.addLayer({id:lineId,type:'line',source:lineId,paint:{'line-color':'#77ed91','line-width':5}},
        routeMap.getLayer('gridatlas-satnav-waypoints-via') ? 'gridatlas-satnav-waypoints-via' : undefined);
      drawn = geometry;
    }
    function attachMap() {
      gate.attachMap();
      const next = api.getMap();
      if (next !== routeMap) {
        routeMap?.off('style.load',draw);routeMap = next;
        routeMap?.on('style.load',draw);drawn = null;
      }
      draw();
      clearHeader();
    }
    function clearRoute(status) {
      routeState = status;geometry = null;follow = null;arrived = false;sourceNote.hidden = true;draw();
    }
    async function calculate(points, revision) {
      try {
        routerPromise ??= import(new URL('tools/satnav/walk/council/council-router.mjs',root))
          .then(module => module.loadPedestrianRouter(api.maths)).catch(error => {routerPromise = null;throw error;});
        const route = await routerPromise;
        if (request !== revision) return;
        const coordinates = [];
        let publication;
        for (let i = 1; i < points.length; i++) {
          const result = route(points[i-1],points[i]);
          if (result.status !== 'mapped') {
            if (result.reason === 'footpath-data-unavailable') routerPromise = null;
            clearRoute('unavailable');render();return;
          }
          publication = result;
          const leg = result.geometry.coordinates;
          if (i > 1 && api.maths.distanceKm(...coordinates.at(-1),...leg[0]) > 0.0001) {
            clearRoute('unavailable');render();return;
          }
          for (let j = i === 1 ? 0 : 1; j < leg.length; j++) coordinates.push(leg[j]);
          if (coordinates.length > 20_000) {clearRoute('unavailable');render();return;}
        }
        geometry = {type:'LineString',coordinates};
        follow = createRouteFollower(geometry,api.maths);
        sourceNote.querySelector('span').textContent = publication.attribution + ' ';
        const [closures,licence] = sourceNote.querySelectorAll('a');
        closures.href = publication.closureNotices;licence.href = publication.licence;sourceNote.hidden = false;
        routeState = 'mapped';draw();render();
      } catch {
        if (request === revision) {clearRoute('unavailable');render();}
      }
    }
    function syncPlan() {
      if (gate.selected() && (!gate.matchesPlan() || choose() || (mode.value === 'gate' && !api.isExample()))) {
        mode.value = 'direct';
        gate.select();
        api.leaveExample();
      }
      const pins = api.getPins(), [from] = api.getEndpoints();
      targets = walkTargets(pins,from,choose());
      direct.setTargets(targets);
      if (mode.value === 'mapped') {
        const fix = api.getFix();
        if (!from && !walkingOrigin && compass.fixQuality(fix) === 'usable') walkingOrigin = [fix.longitude,fix.latitude];
        const origin = from ?? walkingOrigin;
        const points = origin && targets.length ? [origin,...targets.map(pin => pin.coordinate)] : [];
        const next = JSON.stringify(points);
        if (key !== next) {
          key = next;const revision = ++request;
          clearRoute(points.length >= 2 ? 'loading' : 'none');
          if (points.length >= 2) void calculate(points,revision);
        }
      } else if (key) {key = '';request++;clearRoute('none');}
      render();
    }
    function liveRoute(fix) {
      const now = Date.now();
      const projection = follow(fix,now);
      if (projection.status !== 'ok') return 'Position on mapped path uncertain';
      if (projection.offRoute) return 'Away from mapped footpath';
      const end = geometry.coordinates.at(-1);
      // No single-fix route arrival; routed modes are gated during 17A.
      arrived = false;
      if (arrived) return 'Near mapped path end · verify position and access';
      const next = geometry.coordinates[projection.segmentIndex + 1];
      const forward = compass.guide(fix,{coordinates:next},now);
      const parts = [distance(projection.remainingM) + ' remaining'];
      if (Number.isFinite(forward?.bearingDeg)) parts.push(bearing(forward.bearingDeg));
      return parts.join(' · ');
    }
    function renderRegional(sample) {
      const label=(mode.value==='walking'?'Walking · mapped distance':objective.value==='fastest'?'Driving · estimated time':'Driving · mapped distance')+(national ? ' · CC-001 walking pilot · OpenStreetMap contributors · ODbL 1.0 · coverage and access unverified' : ' · Oxford pilot · '+snapshot.attribution);
      function show(snapshot){
        const next=snapshot?.geometry??null;
        const k=next?JSON.stringify(next.coordinates):'';
        if(k!==routeDrawKey || (!next&&geometry)){geometry=next;routeDrawKey=k;draw();}
        const status=snapshot?.status??'waiting-gps';
        if(status==='tracking'&&snapshot.instruction?.kind==='route')
          return (national&&snapshot.instruction.junction
            ? 'Turn '+snapshot.instruction.junction.kind+' in '+Math.max(1,Math.round(snapshot.instruction.junction.distanceM))+' m · '
            : '')+label+' · '+distance(snapshot.instruction.remainingM)+' remaining · snapshot only · check access · no live traffic';
        const messages={routing:'Calculating route',unavailable:'Route unavailable',offline:'Offline · route hidden','retry-exhausted':'Route unavailable · retry budget exhausted','retry-wait':'Waiting before retry',timeout:'Route request timed out',suspect:'Position away from route · checking',uncertain:'Position uncertain',deviated:'Recalculating route','waiting-gps':'Waiting for accurate fresh GPS'};
        return label+' · '+(messages[status]??'Waiting for route');
      }
      if(!active){show(null);return stopped?'Guidance stopped':label+' · limited area; verify current access';}
      if(targets.length!==1){recovery.stop();recoveryKey='';show(null);return label+' · select one destination; use manual mode for ordered pins';}
      const target=targets[0].coordinate;
      const wanted=JSON.stringify([mode.value,mode.value==='driving'?objective.value:'shortest',target]);
      if(document.hidden||!sample||sample.timestampMs<=resumeAfter){recovery.stop();show(null);return label+' · Waiting for fresh GPS';}
      if(wanted!==recoveryKey){
        recovery.setJourney({mode:mode.value,target,objective:mode.value==='driving'?objective.value:'shortest'});
        recoveryKey=wanted;
      }
      recovery.network(navigator.onLine);
      if(!recovery.snapshot().active)recovery.start(sample);
      else recovery.ingest(sample);
      return show(recovery.tick());
    }
    function render() {
      start.hidden = active;stop.hidden = !active;
      panel.satnavOrientationTarget=null;
      const isPath = mode.value === 'mapped';
      const label = isPath ? 'Mapped footpath · shortest unverified' : 'Manual orientation · straight-line guidance';
      objective.hidden = mode.value !== 'driving';
      start.disabled = unsupported();
      let text = '';
      if (unsupported()) text = 'Route unavailable · no verified regional service or graph';
      else if (routed()) text = renderRegional(api.getFix());
      else if (gate.selected()) text = gate.describe(active, stopped);
      else if (stopped && !active) text = 'Walk stopped';
      else if (isPath && routeState === 'unavailable') text = 'Mapped footpath unavailable here · no route';
      else if (isPath && routeState === 'loading') text = 'Checking mapped footpaths';
      else if (active && document.hidden) {direct.suspend();text = label + ' · Guidance suspended';}
      else if (active) {
        const sample = api.getFix();
        const quality = compass.fixQuality(sample);
        if (sample?.timestampMs <= resumeAfter || (resumeAfter > -Infinity && !sample)) text = label + ' · Waiting for a fresh GPS fix';
        else if (!targets.length) text = label + ' · Tap TO, then tap your destination on the map';
        else if (quality !== 'usable') {direct.locate(sample);text = label + ' · ' + (quality === 'poor' ? 'Waiting for more accurate GPS' : 'Waiting for a fresh GPS fix');}
        else if (isPath) text = routeState === 'mapped' ? label + ' · ' + liveRoute(sample) + ' · check current access' : 'Waiting for route origin';
        else {
          const guidance = direct.locate(sample);
          panel.satnavOrientationTarget = guidance.status==='guiding' ? targets[guidance.targetIndex]?.coordinate : null;
          if (guidance.status === 'complete') text = label + ' · Near last pin · verify position and access';
          else if (guidance.status === 'guiding') {
            const [, destination] = api.getEndpoints();
            const parts = [label];
            if (targets.length > 1) {
              if (destination) {
                const metres = api.maths.distanceKm(sample.longitude, sample.latitude, ...destination) * 1000;
                parts.push(distance(metres) + ' straight to destination');
              }
              parts.push('Waypoint ' + (guidance.targetIndex + 1) + ' of ' + targets.length, distance(guidance.distanceM) + ' to waypoint');
            } else {
              parts.push(distance(guidance.distanceM) + (destination ? ' straight to destination' : ' straight to waypoint'));
            }
            if (Number.isFinite(guidance.bearingDeg)) parts.push(bearing(guidance.bearingDeg));
            if (targets.length > 1) parts.push(distance(guidance.remainingM) + ' geometric distance via pins');
            text = parts.join(' · ');
          } else text = label + ' · Waiting for a fresh GPS fix';
        }
      } else if (isPath && routeState === 'mapped') text = 'Mapped footpath ready · shortest unverified · check current access';
      if (message.textContent !== text) message.textContent = text;
    }
    start.onclick = () => {
      if (unsupported()) {render();return;}
      resetRecovery();
      active = true;stopped = false;arrived = false;walkingOrigin = null;direct.restart();
      // This is the UI's existing user-initiated watch. It freezes a missing
      // FROM on the first usable fix and preserves an imported or hand-picked FROM.
      if (!api.isTracking()) gps.click();
      if (!api.isTracking()) {active = false;stopped = true;}
      if (active) {gate.begin();recoveryTimer=setInterval(render,1000);}
      syncPlan();
    };
    function stopWalk(reason) {
      resetRecovery();
      gate.end(typeof reason === 'string' ? reason : 'location stopped');
      active = false;stopped = true;walkingOrigin = null;
      request++;key = '';clearRoute('none');direct.restart();render();
    }
    stop.onclick = () => {stopWalk('stop walk');if (api.isTracking()) stopGps.click();};
    mode.onchange = () => {
      // Explicit mode selection invalidates old route state before any reentrant plan event.
      resetRecovery();
      active = false;walkingOrigin = null;stopped = false;arrived = false;direct.restart();
      request++;key = '';clearRoute('none');
      gate.select();
      if (!gate.selected()) api.leaveExample();
      syncPlan();
    };
    objective.onchange = () => {request++;key = '';recovery.stop();recoveryKey='';routeDrawKey='';clearRoute('none');render();};
    panel.addEventListener('satnav:fix',() => {
      if (stopped && !active) {render();return;}
      if (mode.value === 'mapped' && !walkingOrigin && !api.getEndpoints()[0]) syncPlan();
      else render();
    });
    panel.addEventListener('satnav:stop',event=>{if(event.detail==='Location suspended'){resumeAfter=Date.now();direct.suspend(resumeAfter);render();}else stopWalk(event);});
    panel.addEventListener('satnav:pins',()=>{if(!routed()){recovery.stop();recoveryKey='';}syncPlan();});
    panel.addEventListener('satnav:map',attachMap);
    panel.addEventListener('click',event => {if (event.target.closest?.('[data-loop]')) syncPlan();});
    document.addEventListener('visibilitychange',()=>{resumeAfter=Date.now();direct.suspend(resumeAfter);recovery.stop();if(!routed())recoveryKey='';render();});
    window.addEventListener('offline',()=>{if(routed()){recovery.network(false);render();}});
    window.addEventListener('online',() => {
      if(routed()){recovery.network(true);render();}
      if (mode.value === 'mapped' && routeState === 'unavailable') {routerPromise = null;key = '';syncPlan();}
    });
    window.addEventListener('pagehide',event=>{if(event.persisted){resumeAfter=Date.now();direct.suspend(resumeAfter);resetRecovery();}else stopWalk(event);});
    window.addEventListener('pageshow',event=>{if(event.persisted&&active){resumeAfter=Date.now();direct.suspend(resumeAfter);recoveryTimer=setInterval(render,1000);render();}});
    attachMap();
    if (!api.getPins().length && new URLSearchParams(location.search).has('pilot')) {
      mode.value = 'gate';
      gate.select();
    }
    syncPlan();
  }
  document.addEventListener('satnav:ready',mount);
  mount();
}().catch(error => console.error('SatNav walking controls failed',error));
