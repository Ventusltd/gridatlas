// GridAtlas V9.201 — synchronous search ownership; no DOM, GPS or network side effects.
export function createDestinationGate() {
  let epoch = 0;
  let input = null;
  let request = null;
  let accepted = new Map();
  function invalidate() {
    epoch += 1;
    input = null;
    request = null;
    accepted = new Map();
  }
  function onInput(query) {
    invalidate();
    if (typeof query !== 'string') throw new TypeError('query must be a string');
    input = Object.freeze({epoch, query: query.trim()});
    return input;
  }
  function beginRequest(ticket) {
    if (ticket !== input || !input?.query) return null;
    accepted = new Map();
    request = Object.freeze({epoch, query: input.query});
    return request;
  }
  function publish(ticket, results) {
    if (!request || ticket !== request) return null;
    if (!Array.isArray(results)) throw new TypeError('results must be an array');
    const next = new Map();
    for (const item of results) {
      if (typeof item?.id !== 'string' || !item.id.trim() || next.has(item.id))
        throw new TypeError('result identities must be nonempty and unique');
      if (!validDestinationCoordinate(item.at)) throw new RangeError('invalid destination coordinate');
      const handle = Object.freeze({
        id: item.id,
        at: Object.freeze([...item.at]),
        label: typeof item.label === 'string' ? item.label : item.id,
        provider: typeof item.provider === 'string' ? item.provider : null,
        precision: typeof item.precision === 'string' ? item.precision : null,
        epoch
      });
      next.set(item.id, handle);
    }
    accepted = next;
    return Object.freeze([...next.values()]);
  }
  // Caller must supply a synchronous, atomic controller operation. A rejected
  // operation must not mutate navigation state or GPS ownership.
  function transfer(handle, commit) {
    if (!handle || accepted.get(handle.id) !== handle)
      return Object.freeze({ok:false, reason:'stale-result'});
    if (typeof commit !== 'function') throw new TypeError('commit must be a function');
    const outcome = commit(handle);
    if (outcome?.then) throw new TypeError('destination commit must be synchronous');
    if (outcome?.ok !== true) return Object.freeze({ok:false, reason:outcome?.reason || 'destination-rejected'});
    invalidate();
    return Object.freeze({ok:true});
  }
  return Object.freeze({onInput, beginRequest, publish, invalidate, transfer});
}

export function validDestinationCoordinate(at) {
  return Array.isArray(at) && at.length === 2 &&
    at.every(n => typeof n === 'number' && Number.isFinite(n)) &&
    Math.abs(at[0]) <= 180 && Math.abs(at[1]) <= 90;
}

export function validateDestinationLeg(previous, destination, distanceKm) {
  if (!validDestinationCoordinate(destination) ||
      (previous !== null && !validDestinationCoordinate(previous)))
    return Object.freeze({ok:false, reason:'invalid-coordinate'});
  if (previous === null) return Object.freeze({ok:true, km:null});
  if (typeof distanceKm !== 'function') throw new TypeError('distanceKm must be a function');
  const km = distanceKm(previous, destination);
  if (!Number.isFinite(km) || km < 0) return Object.freeze({ok:false, reason:'invalid-distance'});
  return Object.freeze(km <= 2 ? {ok:true, km} : {ok:false, reason:'over-limit', km});
}
