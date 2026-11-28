import {createGateHandoff} from '../handoff.mjs';
import {createGateLog} from './observations.mjs';
import {pilot} from '../pilot/plan.mjs';
import {replayGateChecks} from '../pilot/replay.mjs';

const roadURL = new URL('../pilot/road.json', import.meta.url);
const sourceId = 'satnav-saved-road';
const metres = value => Math.round(value) + ' m';

export function mountGateControls({api, compass, message, start, mode, render, isActive}) {
  let imported = null, plan = pilot, gate = null, coordinates = [];
  const panel = document.getElementById('satnav-compact');
  const log = createGateLog(window.__GRIDATLAS_ATLAS__.generation, navigator.userAgent, navigator.platform);
  panel.satnavGateLog = log;
  let startedAt = 0;
  const jobOption = new Option('', 'job');
  const isJob = () => mode.value === 'job' && imported !== null;
  const endpoints = ['from', 'to'].map(id => {
    const name = document.createElement('strong');
    name.className = 'satnav-job-name';
    document.querySelector('#satnav-' + id).append(name);
    return name;
  });
  mode.add(new Option('Road to field · Pilot asset', 'gate'));
  const actions = document.createElement('div');
  actions.id = 'satnav-gate-actions';
  actions.hidden = true;
  const context = document.createElement('span');
  const manual = document.createElement('button');
  manual.type = 'button';
  manual.id = 'satnav-start-field';
  const replay = document.createElement('button');
  replay.type = 'button';
  replay.textContent = 'Replay gate checks';
  const findings = document.createElement('output');
  findings.setAttribute('aria-live', 'polite');
  actions.append(context, manual, replay, findings);
  const switchNote = document.createElement('p');
  switchNote.id = 'satnav-gate-switch';
  switchNote.setAttribute('role', 'status');
  switchNote.hidden = true;
  message.after(switchNote, actions);
  const selected = () => mode.value === 'gate' || isJob();

  let revision = 0, roadStatus = 'idle', savedRoad = null, geometry = null, map = null, framePending = false;

  replay.onclick = () => {
    if (!savedRoad) return;
    findings.textContent = replayGateChecks(savedRoad, api.maths, compass).map(({label, leg}) =>
      label + ' → ' + (leg === 'road' ? 'Road' : 'Field')).join(' · ');
  };
  function framePlan() {
    if (!framePending || !map) return;
    framePending = false;
    if (api.isTracking() && !isJob()) return;
    const bounds = [plan.roadStart, plan.gate.roadside, plan.gate.fieldSide, ...(geometry?.coordinates ?? []), ...coordinates].reduce(([sw, ne], [x, y]) =>
      [[Math.min(sw[0], x), Math.min(sw[1], y)], [Math.max(ne[0], x), Math.max(ne[1], y)]],
      [[180, 90], [-180, -90]]);
    let padding = 55;
    if (isJob()) {
      const canvas = map.getCanvas().getBoundingClientRect();
      const panelBox = panel.getBoundingClientRect();
      const header = document.getElementById('gridatlas-menu-bar')?.getBoundingClientRect();
      const left = Math.ceil(panelBox.right - canvas.left) + 12;
      const top = Math.max(16, Math.ceil((header?.bottom ?? canvas.top) - canvas.top) + 12);
      if (canvas.width - left > 64 && canvas.height - top > 90) {
        padding = {left, top, right:16, bottom:55};
      }
    }
    map.fitBounds(bounds, {padding, maxZoom:17, duration:0});
  }
  function draw() {
    if (!map?.getLayer('l-sat')) return;
    const data = {type:'FeatureCollection', features:geometry && selected()
      ? [{type:'Feature', properties:{method:'Saved driving route'}, geometry}] : []};
    const source = map.getSource(sourceId);
    if (source) source.setData(data);
    else if (data.features.length) map.addSource(sourceId, {type:'geojson', data});
    if (data.features.length && !map.getLayer(sourceId)) {
      map.addLayer({id:sourceId, type:'line', source:sourceId,
        paint:{'line-color':'#78adff', 'line-width':5}}, map.getLayer('gridatlas-satnav-waypoints-via') ? 'gridatlas-satnav-waypoints-via' : undefined);
    }
  }
  function attachMap() {
    const next = api.getMap();
    if (next === map) return;
    map?.off('style.load', draw);
    map = next;
    map?.on('style.load', draw);
    framePlan();
    draw();
  }
  async function loadRoad(epoch) {
    try {
      const response = await fetch(roadURL);
      if (!response.ok) throw new Error('Saved road unavailable');
      const saved = await response.json();
      if (epoch !== revision) return;
      if (!gate.setRoad(saved)) throw new Error('Saved road endpoint mismatch');
      roadStatus = 'ready';
      savedRoad = saved;
      geometry = saved.response.routes[0].geometry;
    } catch {
      if (epoch !== revision) return;
      roadStatus = 'unavailable';
    }
    draw();
    render();
  }
  function begin(action = 'start-walk') {
    gate?.restart();
    startedAt = Date.now();
    if (selected()) log.start(plan, geometry, action);
  }
  function select() {
    log.stop('changed plan or mode');
    switchNote.hidden = true;
    revision++;
    plan = isJob() ? imported.plan : pilot;
    gate = isJob() ? imported.model : createGateHandoff(plan, api.maths, compass);
    coordinates = [plan.gate.centre, ...plan.fieldPins.map(pin => pin.coordinate)];
    gate.restart();
    for (const [i, label] of endpoints.entries()) {
      label.textContent = isJob() ? [plan.gate.name, plan.assetName][i] : '';
      label.parentElement.classList.toggle('satnav-job-endpoint', isJob());
    }
    geometry = null;
    savedRoad = null;
    framePending = selected();
    findings.textContent = '';
    actions.hidden = true;
    draw();
    if (!selected()) return;
    roadStatus = isJob() ? (imported.warning ? 'unavailable' : 'ready') : 'loading';
    geometry = isJob() ? imported.geometry : null;
    if (isActive()) begin('select-guidance');
    api.replacePlan(coordinates);
    framePlan();
    draw();
    if (!isJob()) void loadRoad(revision);
  }
  function useJob(job) {
    imported = job;
    jobOption.textContent = 'Road to field · ' + job.plan.assetName;
    if (!jobOption.parentElement) mode.add(jobOption);
    mode.value = 'job';
    select();
  }

  function matchesPlan() {
    const pins = api.getPins();
    return pins.length === coordinates.length && pins.every((pin, i) =>
      pin.coordinate.every((value, j) => value === coordinates[i][j]));
  }
  manual.onclick = () => {
    if (!selected()) return;
    const action = start.hidden ? 'start-field-leg' : 'start-on-foot';
    if (!start.hidden) start.click();
    if (start.hidden) {
      log.append(action, {source:'manual'});
      if (gate.startField()) render();
    }
  };
  function describe(active, stopped) {
    let fix = active ? api.getFix() : null;
    if (fix && fix.timestampMs < startedAt) fix = null;
    const result = gate.locate(fix);
    if (active) log.observe(fix, result, plan.assetName);
    const onRoad = result.leg === 'road';
    if (!active || onRoad || !isJob()) switchNote.hidden = true;
    else if (switchNote.hidden) {
      const automatic = result.enteredBy === 'crossing';
      const when = new Date(automatic && fix ? fix.timestampMs : Date.now());
      const clock = when.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false});
      switchNote.textContent = (automatic ? 'Automatic switch' : 'Manual field start') + ' · ' + clock + ' · ' + plan.gate.name;
      switchNote.hidden = false;
    }
    const offer = onRoad && result.agreed && !result.locked &&
      (!active || result.nearby || roadStatus === 'unavailable');
    replay.hidden = isJob() || active || roadStatus !== 'ready';
    if (active) findings.textContent = '';
    actions.hidden = !offer;
    context.textContent = active && result.nearby ? 'Entrance nearby · ' : '';
    manual.textContent = active ? 'Start field leg' : 'Start on foot';
    if (!active && stopped) return 'Walk stopped';
    if (!onRoad) {
      const label = 'Field · Straight line';
      if (result.status === 'complete') return label + ' · Arrived at ' + plan.assetName;
      if (result.status !== 'guiding') return label + ' · Waiting for accurate, fresh GPS';
      const bearing = Number.isFinite(result.bearingDeg) ? ' · ' + (Math.round(result.bearingDeg) % 360) + '° true' : '';
      return label + ' · ' + result.target + bearing + ' · ' + metres(result.remainingM) + ' remaining';
    }
    if (result.locked) return plan.gate.name + ' locked · Choose another entrance';
    if (!result.agreed) return 'Choose entrance';
    const parts = ['Road · ' + result.target];
    if (roadStatus === 'loading') parts.push('Loading saved road');
    else if (!result.roadAvailable) parts.push(isJob() ? imported.warning : 'Saved road unavailable');
    else if (!active) parts.push(metres(result.roadLengthM) + ' saved driving route');
    else if (result.quality !== 'usable') parts.push('Waiting for accurate, fresh GPS');
    else if (result.roadRemainingM !== null) parts.push(metres(result.roadRemainingM) + ' road remaining');
    else parts.push('Position on saved road uncertain');
    if (Number.isFinite(result.gateDistanceM)) parts.push(metres(result.gateDistanceM) + ' to entrance');
    parts.push(metres(result.fieldLengthM) + ' field');
    if (!active && !isJob()) parts.push('Synthetic pilot');
    if (isJob() && plan.synthetic) parts.push('Fictional job');
    return parts.join(' · ');
  }
  document.addEventListener('visibilitychange', () => {
    log.append(document.hidden ? 'page-hidden' : 'page-visible', {source:'browser', guidance:message.textContent});
  });
  document.addEventListener('click', event => {
    const control = event.target.closest?.('#satnav-compact button, #satnav-compact summary, #gridatlas-dash-toggle, #fs-curtain input[data-layer-id]');
    if (!control || [start, manual].includes(control)) return;
    log.append('tap', {source:'manual', control:control.id || control.dataset.layerId || control.textContent.trim().slice(0,80)});
  }, true);
  function end(reason) {
    log.stop(reason);
    gate?.restart();
  }
  return {selected, select, useJob, matchesPlan, attachMap, describe, begin, end};
}
