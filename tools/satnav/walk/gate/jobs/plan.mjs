import {createGateHandoff} from '../handoff.mjs';

export const JOB_SCHEMA = 'ventus.satnav.gate-job.v1';

function label(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Missing ' + field + '.');
  if (value.length > 200) throw Error('Shorten ' + field + ' to 200 characters.');
  return value.trim();
}

function point(value, field) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(Number.isFinite) ||
      Math.abs(value[0]) > 180 || Math.abs(value[1]) > 90) {
    throw Error('Check ' + field + '. Use [longitude, latitude] in WGS84.');
  }
  return value.slice();
}

// A missing job item rejects the import. An explicitly unavailable or wrong
// approach leaves a complete, named field plan which can be started on foot.
export function prepareGateJob(doc, maths, compass) {
  if (doc?.schema !== JOB_SCHEMA) throw Error('Choose a SatNav entrance job.');
  const input = doc.gate;
  if (!input) throw Error('Missing agreed entrance.');
  const gate = {
    id: label(input.id, 'entrance reference'),
    name: label(input.name, 'entrance name'),
    centre: point(input.centre, 'entrance centre'),
    roadside: point(input.roadside, 'roadside arrival point'),
    fieldSide: point(input.fieldSide, 'point inside the field'),
    widthM: input.widthM,
    agreed: input.agreed === true,
    locked: input.locked ?? false,
  };
  if (!gate.agreed) throw Error('Confirm the agreed entrance for ' + gate.name + '.');
  if (typeof gate.locked !== 'boolean') throw Error('Check the locked status of ' + gate.name + '.');
  if (!Number.isFinite(gate.widthM) || gate.widthM <= 0) throw Error('Enter the measured opening width in metres for ' + gate.name + '.');
  if (maths.distanceKm(...gate.centre, ...gate.fieldSide) * 1000 < 3) throw Error('Place the field-side point at least 3 m inside ' + gate.name + '.');

  const roadStart = point(doc.roadStart, 'start of the saved driving approach');
  const assetName = label(doc.assetName, 'asset name');
  if (!Array.isArray(doc.fieldPins) || !doc.fieldPins.length || doc.fieldPins.length >= 20000) {
    throw Error('Provide 1 to 19,999 ordered field pins ending at ' + assetName + '.');
  }
  const ids = new Set([gate.id]);
  const fieldPins = doc.fieldPins.map((pin, index) => {
    const field = 'field pin ' + (index + 1);
    const id = label(pin?.id, field + ' reference');
    if (ids.has(id)) throw Error('Use a unique reference for ' + field + '.');
    ids.add(id);
    return {id, name:label(pin.name, field + ' name'), coordinate:point(pin.coordinate, field)};
  });
  if (fieldPins.at(-1).name !== assetName) throw Error('The last field pin must be the destination, ' + assetName + '.');
  if (!Object.hasOwn(doc, 'savedRoad')) throw Error('Missing saved driving approach. Supply savedRoad, or null for a field-only job.');

  const plan = {gate, assetName, roadStart, fieldPins, synthetic:doc.synthetic === true};
  const model = createGateHandoff(plan, maths, compass);
  const bearing = maths.initialBearingDeg(...gate.centre, ...gate.fieldSide);
  const roadsideBearing = maths.initialBearingDeg(...gate.centre, ...gate.roadside);
  const offset = maths.distanceKm(...gate.centre, ...gate.roadside) * 1000;
  const angle = (roadsideBearing - bearing) * Math.PI / 180;
  const besideGate = offset <= 35 && offset * Math.cos(angle) < -1 && Math.abs(offset * Math.sin(angle)) <= gate.widthM / 2;
  let warning = '';
  if (doc.savedRoad === null) warning = 'Saved road unavailable for ' + gate.name;
  else if (!besideGate || !model.setRoad(doc.savedRoad)) warning = 'Check the saved driving approach to ' + gate.name;
  const geometry = !warning ? doc.savedRoad.response.routes[0].geometry : null;
  return {plan, model, geometry, warning};
}
