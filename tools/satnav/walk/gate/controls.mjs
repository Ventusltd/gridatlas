import {createGateHandoff} from './handoff.mjs';
import {pilot} from './pilot/plan.mjs';
import {replayGateChecks} from './pilot/replay.mjs';

const roadURL = new URL('./pilot/road.json', import.meta.url);
const coordinates = [pilot.gate.centre, ...pilot.fieldPins.map(pin => pin.coordinate)];
const sourceId = 'satnav-saved-road';
const metres = value => Math.round(value) + ' m';

export function mountGateControls({api, compass, message, start, mode, render}) {
  const gate = createGateHandoff(pilot, api.maths, compass);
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
  message.after(actions);
  const selected = () => mode.value === 'gate';

  let revision = 0, roadStatus = 'idle', savedRoad = null, geometry = null, map = null, framePending = false;

  replay.onclick = () => {
    if (!savedRoad) return;
    findings.textContent = replayGateChecks(savedRoad, api.maths, compass).map(({label, leg}) =>
      label + ' → ' + (leg === 'road' ? 'Road' : 'Field')).join(' · ');
  };
  function framePlan() {
    if (!framePending || !map) return;
    framePending = false;
    if (api.isTracking()) return;
    const bounds = [pilot.roadStart, ...coordinates].reduce(([sw, ne], [x, y]) =>
      [[Math.min(sw[0], x), Math.min(sw[1], y)], [Math.max(ne[0], x), Math.max(ne[1], y)]],
      [[180, 90], [-180, -90]]);
    map.fitBounds(bounds, {padding:55, maxZoom:17, duration:0});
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
  function select() {
    revision++;
    gate.restart();
    gate.setRoad(null);
    geometry = null;
    savedRoad = null;
    framePending = selected();
    findings.textContent = '';
    actions.hidden = true;
    draw();
    if (!selected()) return;
    roadStatus = 'loading';
    api.replacePlan(coordinates);
    framePlan();
    void loadRoad(revision);
  }
  function matchesPlan() {
    const pins = api.getPins();
    return pins.length === coordinates.length && pins.every((pin, i) =>
      pin.coordinate.every((value, j) => value === coordinates[i][j]));
  }
  manual.onclick = () => {
    if (!selected()) return;
    if (!start.hidden) start.click();
    if (start.hidden && gate.startField()) render();
  };
  function describe(active, stopped) {
    const result = gate.locate(active ? api.getFix() : null);
    const onRoad = result.leg === 'road';
    const offer = onRoad && result.agreed && !result.locked &&
      (!active || result.nearby || roadStatus === 'unavailable');
    replay.hidden = active || roadStatus !== 'ready';
    if (active) findings.textContent = '';
    actions.hidden = !offer;
    context.textContent = active && result.nearby ? 'Entrance nearby · ' : '';
    manual.textContent = active ? 'Start field leg' : 'Start on foot';
    if (!active && stopped) return 'Walk stopped';
    if (!onRoad) {
      const label = 'Field · Straight line';
      if (result.status === 'complete') return label + ' · Arrived at ' + pilot.assetName;
      if (result.status !== 'guiding') return label + ' · Waiting for accurate, fresh GPS';
      const bearing = Number.isFinite(result.bearingDeg) ? ' · ' + (Math.round(result.bearingDeg) % 360) + '° true' : '';
      return label + ' · ' + result.target + bearing + ' · ' + metres(result.remainingM) + ' remaining';
    }
    if (result.locked) return 'Gate locked · Choose another entrance';
    if (!result.agreed) return 'Choose entrance';
    const parts = ['Road · ' + result.target];
    if (roadStatus === 'loading') parts.push('Loading saved road');
    else if (!result.roadAvailable) parts.push('Saved road unavailable');
    else if (!active) parts.push(metres(result.roadLengthM) + ' saved driving route');
    else if (result.quality !== 'usable') parts.push('Waiting for accurate, fresh GPS');
    else if (result.roadRemainingM !== null) parts.push(metres(result.roadRemainingM) + ' road remaining');
    else parts.push('Position on saved road uncertain');
    if (Number.isFinite(result.gateDistanceM)) parts.push(metres(result.gateDistanceM) + ' to entrance');
    parts.push(metres(result.fieldLengthM) + ' field');
    if (!active) parts.push('Synthetic pilot');
    return parts.join(' · ');
  }
  return {selected, select, matchesPlan, attachMap, describe, restart: gate.restart};
}
