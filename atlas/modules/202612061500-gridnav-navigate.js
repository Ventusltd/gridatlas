/* SPDX-License-Identifier: Apache-2.0
   GridAtlas development preview cartridge "gridnav-navigate" (generation 202612061500, lane GATLAS, PATHFINDER-52).
   Development only: not promoted, not accepted. Production atlas/current.json and STATE.md are untouched.

   Implements the Grid Highway navigate contract v1 (CONTRACT.md, lane CONTRACT GAUGEWAY-58) in GridAtlas 2D:
     window.gridatlas = { version:'1', app:'gridatlas', navigate, here, step, handoff, on, off, core: GRIDNAV }
   The shared pure core is atlas/modules/gridnav-core.js (GRIDNAV 1.0.0), vendored byte-for-byte and loaded as the
   cartridge before this one. Nothing here re-implements geodesy, target parsing, URL params or the flight profile.

   Node ids follow the Grid Highway GRAPH rule (lane GRAPH SPANWISE-52, pilot-graph.js nidOf) so that one id names the
   same substation in GridAtlas and in Drone View:
     'sub:' + GRIDNAV.slug(name) + '-' + voltage class (400/275/132/66/33)  ('~N' appended where the graph lists N in
     id_clash), 'sub:ga-N' when unnamed, 'pt:lat,lon' for inferred line junctions; N = index in grid_substations.
   The graph (tools/gridnav/pilot-graph.json, sha256-pinned) is an illustrative model inferred from OpenStreetMap
   lines. A substation with no inferred link has neighbours null (unknown), never [] and never "no connections".

   Honesty: "Illustrative network model from public data. Not live telemetry, not a connection study."
   SCADA-style navigation and readouts only. Unknown values are shown as unknown, never as zero.

   UI: one HWY control in the free slot of the existing compact dock (grid row 1, column 4), opening one small sheet:
   go-to box, previous/next along the highway, readout, Highway mode (all grid layers on) and
   "Open in Drone View (3D)", which hands the same place, node and layers to Drone View through the shared URL params.
   Incoming links carrying node=, mode=highway or source_app=pilot are flown to on load (never when repd_ref is set:
   the exact REPD receiver owns those links). */
(function () {
  'use strict';
  const W = window, D = document, GEN = '202612061500';
  const G = W.GRIDNAV;
  if (!G || G.version !== '1.0.0') { console.error('[GRIDNAV] gridnav-core 1.0.0 missing; navigate not installed'); return; }
  if (W.gridatlas) { console.warn('[GRIDNAV] window.gridatlas already present; not overwritten'); return; }

  const HONESTY = 'Illustrative network model from public data. Not live telemetry, not a connection study.';
  const root = new URL('../../../', location.href);
  const GRAPH_URL = new URL('tools/gridnav/pilot-graph.json', root).href;
  const GRAPH_SHA256 = 'c87b8b416280637c71cc72dd0b8108ef1731bc17dd53acae8fe626391c3b5be0';
  const SUBS_URL = new URL('data/grid_substations.geojson', D.baseURI).href;
  const SUBS_SOURCE = 'OpenStreetMap via GridAtlas atlas-v9; links inferred (illustrative, not live)';
  const JUNCTION_SOURCE = 'Inferred line junction from OpenStreetMap lines via GridAtlas atlas-v9 (illustrative)';
  // Shared layer names (GRIDNAV.LAYERS) -> this shell's layer controls (input[data-layer-id]).
  const LAYER_MAP = { '400': ['400'], '275': ['275'], '132': ['132'], '66': ['66'], subs: ['subs'], ukpn: ['ukpn_secondary'], repd: ['solar', 'wind', 'bess'] };
  const DEFAULT_ZOOM = { substation: 14, secondary: 16, line: 12, repd: 14, point: 13 };
  const MAX_LEGS = 24;

  const status = { schema: 'gridatlas.gridnav.v1', generation: GEN, core: G.version, model: 'idle', graph: 'idle',
    substations: null, graphNodes: null, url: null, errors: [] };
  const note = e => { status.errors.push(String(e && e.message || e)); if (status.errors.length > 20) status.errors.shift(); };

  // ------------------------------------------------------------------ events
  const listeners = Object.create(null);
  function on(name, fn) { if (typeof fn === 'function') (listeners[name] = listeners[name] || new Set()).add(fn); }
  function off(name, fn) { if (listeners[name]) listeners[name].delete(fn); }
  function emit(name, detail) {
    for (const fn of Array.from(listeners[name] || [])) { try { fn(detail); } catch (e) { note(e); } }
    try { W.dispatchEvent(new CustomEvent('gridatlas:' + name, { detail })); } catch (e) { note(e); }
  }

  // ------------------------------------------------------------------ network model (graph + every substation)
  const M = { nodes: [], byKey: new Map(), adj: [], clash: new Set(), ready: false, loading: null };
  function clsOf(v) { // = pilot-graph.js clsOf
    let mx = 0; String(v == null ? '' : v).split(/[;,:]/).forEach(t => { const x = parseFloat(t); if (x > mx) mx = x; });
    return mx >= 350000 ? 400 : mx >= 200000 ? 275 : mx >= 100000 ? 132 : mx >= 50000 ? 66 : mx > 0 ? 33 : null;
  }
  function nidOf(r) { // = pilot-graph.js nidOf
    if (r.kind === 'junction') return 'pt:' + r.lat.toFixed(5) + ',' + r.lon.toFixed(5);
    const n = r.gid.slice(1), sl = G.slug(r.name);
    if (!sl) return 'sub:ga-' + n;
    return 'sub:' + sl + (r.kv ? '-' + r.kv : '') + (M.clash.has(n) ? '~' + n : '');
  }
  function addNode(r) {
    r.i = M.nodes.length; r.nid = nidOf(r); M.nodes.push(r); M.adj[r.i] = M.adj[r.i] || [];
    M.byKey.set(r.gid, r); if (!M.byKey.has(r.nid)) M.byKey.set(r.nid, r);
    return r;
  }
  async function sha256Hex(buf) {
    const d = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
  }
  async function getBytes(url) {
    const r = await fetch(url, { cache: 'force-cache' });
    if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
    return r.arrayBuffer();
  }
  function loadModel() {
    if (M.loading) return M.loading;
    status.model = 'loading';
    M.loading = (async () => {
      let graph = null;
      try {
        status.graph = 'loading';
        const buf = await getBytes(GRAPH_URL);
        if (await sha256Hex(buf) !== GRAPH_SHA256) throw new Error('graph sha256 mismatch');
        graph = JSON.parse(new TextDecoder().decode(buf));
        if (graph.schema !== 'gridhighway.graph.v1') throw new Error('graph: unexpected schema');
      } catch (e) { graph = null; status.graph = 'unavailable: ' + (e && e.message || e); note(e); }
      if (graph) {
        (graph.id_clash || []).forEach(n => M.clash.add(String(n)));
        graph.nodes.forEach(r => addNode({ gid: r[0], lat: r[1], lon: r[2], kv: r[3], name: r[4] || null,
          kind: r[0].charAt(0) === 'j' ? 'junction' : 'substation', inGraph: true }));
        graph.edges.forEach(e => {
          const a = M.nodes[e[0]], b = M.nodes[e[1]];
          if (!a || !b) return;
          const km = e[3] > 0 ? e[3] / 1000 : G.haversineKm(a, b);
          M.adj[a.i].push({ to: b.i, km }); M.adj[b.i].push({ to: a.i, km });
        });
        status.graph = 'ready'; status.graphNodes = graph.nodes.length;
      }
      const subs = JSON.parse(new TextDecoder().decode(await getBytes(SUBS_URL)));
      (subs.features || []).forEach((f, k) => {
        const gid = 's' + (String(f.id || '').split(':').pop() || k);
        if (M.byKey.has(gid) || !f.geometry || f.geometry.type !== 'Point') return;
        const c = f.geometry.coordinates, p = f.properties || {};
        addNode({ gid, lat: +c[1], lon: +c[0], kv: clsOf(p.voltage), name: (p.name && String(p.name).trim()) || null,
          kind: 'substation', inGraph: false });
      });
      M.ready = true; status.model = 'ready';
      status.substations = M.nodes.filter(n => n.kind === 'substation').length;
      return M;
    })().catch(e => { status.model = 'failed: ' + (e && e.message || e); note(e); M.loading = null; throw e; });
    return M.loading;
  }
  function neighboursOf(n) { const a = M.adj[n.i]; return a && a.length ? a.slice().sort((x, y) => x.km - y.km).map(e => M.nodes[e.to].nid) : null; }
  function recordOf(n) {
    return { id: n.nid, name: n.name, kind: n.kind === 'junction' ? 'point' : 'substation', kv: n.kv || null, lat: n.lat, lon: n.lon,
      neighbours: neighboursOf(n), source: n.kind === 'junction' ? JUNCTION_SOURCE : SUBS_SOURCE };
  }
  function nodeByNid(id) { const n = M.byKey.get(id); return n && n.nid === id ? n : null; }
  function nodeNear(rec) { // the model node at a record's position (for pt: junctions and step/network starts)
    if (!rec) return null;
    const n = rec.id ? M.byKey.get(rec.id) : null;
    if (n && n.nid === rec.id) return n;
    if (rec.kind !== 'point' && rec.kind !== 'substation') return null;
    let best = null, bd = 0.002; // 2 m
    for (const m of M.nodes) { if (Math.abs(m.lat - rec.lat) > 0.001) continue; const d = G.haversineKm(m, rec); if (d < bd) { bd = d; best = m; } }
    return best;
  }

  // ------------------------------------------------------------------ resolver hooks (CONTRACT 3.1)
  async function postcodesIo(path) {
    const r = await fetch('https://api.postcodes.io/' + path);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('postcodes.io HTTP ' + r.status);
    const j = await r.json(), x = j && j.result;
    return x && Number.isFinite(+x.latitude) && Number.isFinite(+x.longitude) ? { lat: +x.latitude, lon: +x.longitude, name: x.postcode || x.outcode } : null;
  }
  function hooks() {
    const h = { postcode: q => postcodesIo('postcodes/' + encodeURIComponent(q)), outcode: q => postcodesIo('outcodes/' + encodeURIComponent(q)) };
    if (!M.ready) return h; // byId/byName absent = NOT_READY
    h.byId = id => {
      if (id.indexOf('sub:') !== 0) return null; // ukpn:/repd:/line: are not in this preview's loaded model
      const n = nodeByNid(id);
      return n ? recordOf(n) : null;
    };
    h.byName = q => {
      const ql = q.toLowerCase(), base = s => s.replace(/\s+substation$/i, '');
      const named = M.nodes.filter(n => n.kind === 'substation' && n.name);
      const exact = named.filter(n => n.name.toLowerCase() === ql || base(n.name).toLowerCase() === ql);
      const hits = exact.length ? exact : named.filter(n => n.name.toLowerCase().indexOf(ql) >= 0);
      hits.sort((a, b) => (M.adj[b.i].length ? 1 : 0) - (M.adj[a.i].length ? 1 : 0) || (b.kv || 0) - (a.kv || 0) || a.name.length - b.name.length);
      return hits.slice(0, 50).map(recordOf);
    };
    return h;
  }
  function needsModel(target) {
    try { const p = G.parseTarget(target); return p.kind === 'id' || p.kind === 'name'; } catch (_) { return false; }
  }

  // ------------------------------------------------------------------ map and camera
  const map = () => { const m = W.__GRIDATLAS_V9_MAP__; return m && typeof m.flyTo === 'function' && typeof m.getCenter === 'function' ? m : null; };
  const reducedMotion = () => !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const clampZ = (z, m) => Math.min(Math.min(G.Z_MAX, m ? m.getMaxZoom() : G.Z_MAX), Math.max(Math.max(G.Z_MIN, m ? m.getMinZoom() : G.Z_MIN), z));
  let bound = null, writing = 0, active = null, seq = 0, calls = 0, lastStarted = 0, here = null;
  function bind(m) {
    if (bound === m) return;
    bound = m;
    m.on('movestart', e => { if (!writing && active && e && e.originalEvent) abort('user'); });
    m.on('moveend', () => {
      if (writing || !active || !active.leg) return;
      const job = active;
      queueMicrotask(() => {
        if (active !== job || !job.leg || m.isMoving()) return;
        if (reached(m, job.leg.expect)) { const done = job.leg.done; job.leg = null; done(); } else abort('user');
      });
    });
  }
  function reached(m, want) {
    const c = m.getCenter();
    return G.haversineKm({ lat: c.lat, lon: c.lng }, want) < 0.002 && Math.abs(m.getZoom() - want.zoom) < 0.02;
  }
  function guarded(fn) { writing++; try { return fn(); } finally { writing--; } }
  function abort(reason) {
    const job = active; if (!job) return;
    active = null;
    const m = map();
    if (m && reason === 'signal' && m.isMoving()) guarded(() => m.stop());
    const c = m ? m.getCenter() : null;
    emit('navigate:abort', { seq: job.seq, record: job.record, reason, at: c ? { lat: c.lat, lon: c.lng } : null, source: job.source });
    job.reject(G.NavigateError('ABORTED', 'navigation ' + (reason === 'user' ? 'stopped by the user' : reason === 'signal' ? 'aborted by signal' : 'superseded'), { target: job.target, reason }));
  }
  function flyLeg(job, m, rec, zoom, duration, peakZoom, bearing) {
    return new Promise(resolve => {
      const expect = { lat: rec.lat, lon: rec.lon, zoom };
      job.leg = { expect, done: resolve };
      const camera = { center: [rec.lon, rec.lat], zoom };
      if (bearing != null) camera.bearing = bearing;
      if (duration <= 0 || reached(m, expect) && (bearing == null || Math.abs(m.getBearing() - bearing) < 0.5)) {
        guarded(() => { if (m.isMoving()) m.stop(); m.jumpTo(camera); });
        setTimeout(() => { if (active === job && job.leg && job.leg.expect === expect) { job.leg = null; resolve(); } }, 0);
        return;
      }
      guarded(() => {
        if (m.isMoving()) m.stop();
        const o = Object.assign(camera, { duration, essential: true });
        if (peakZoom != null && peakZoom < Math.min(zoom, m.getZoom())) o.minZoom = peakZoom;
        m.flyTo(o);
      });
    });
  }
  function networkPath(fromRec, toRec) {
    if (!M.ready) return null;
    const a = nodeNear(fromRec), b = nodeNear(toRec);
    if (!a || !b || a === b || !M.adj[a.i].length || !M.adj[b.i].length) return null;
    const dist = new Map([[a.i, 0]]), prev = new Map(), done = new Set(), open = [a.i];
    while (open.length) { // small graph (about 2,100 nodes): linear-scan Dijkstra is enough
      let k = 0; for (let j = 1; j < open.length; j++) if (dist.get(open[j]) < dist.get(open[k])) k = j;
      const u = open.splice(k, 1)[0];
      if (u === b.i) break;
      if (done.has(u)) continue; done.add(u);
      for (const e of M.adj[u]) {
        const nd = dist.get(u) + e.km;
        if (!dist.has(e.to) || nd < dist.get(e.to)) { dist.set(e.to, nd); prev.set(e.to, u); open.push(e.to); }
      }
    }
    if (!prev.has(b.i)) return null;
    const path = []; for (let v = b.i; v !== a.i; v = prev.get(v)) path.unshift(M.nodes[v]);
    if (path.length > MAX_LEGS) { // keep the route's shape, fly at most MAX_LEGS legs
      const keep = []; for (let j = 1; j <= MAX_LEGS; j++) keep.push(path[Math.round(j * (path.length - 1) / MAX_LEGS)]);
      return keep;
    }
    return path;
  }
  function arrivalZoom(record, o, m) {
    if (Number.isFinite(o.zoom)) return clampZ(o.zoom, m);
    if (Number.isFinite(o.alt) && o.alt > 0) return clampZ(G.altitudeToZoom(o.alt, record.lat), m);
    return clampZ(DEFAULT_ZOOM[record.kind] || 13, m);
  }
  function writeUrl(record, zoom) {
    try {
      const u = new URL(location.href), keep = new URLSearchParams();
      const shared = new Set(['latitude', 'longitude', 'zoom', 'alt', 'node', 'layers', 'mode', 'source_app']);
      u.searchParams.forEach((v, k) => { if (!shared.has(k)) keep.append(k, v); });
      const enc = G.encodeParams({ lat: record.lat, lon: record.lon, zoom, node: record.kind === 'point' ? null : record.id,
        layers: highway.on ? 'all' : undefined, mode: highway.on ? 'highway' : undefined });
      const rest = keep.toString();
      history.replaceState(history.state, '', u.pathname + '?' + (rest ? rest + '&' : '') + enc + u.hash);
    } catch (e) { note(e); }
  }
  function frozen(record, extra) { return Object.freeze(Object.assign(G.nodeRecord(record), extra || {})); }

  async function run(target, o, call) {
    const speed = o.speed === 'hyper' || o.speed === 'normal' ? o.speed : 'fast';
    let via = o.via === 'network' ? 'network' : 'arc';
    const source = typeof o.source === 'string' && o.source ? o.source : 'api';
    const sig = o.signal;
    if (sig && sig.aborted) throw G.NavigateError('ABORTED', 'signal already aborted', { target, reason: 'signal' });
    if (needsModel(target) && !M.ready) {
      await Promise.race([loadModel().catch(() => null), new Promise(r => setTimeout(r, 20000))]);
    }
    const resolved = await G.resolve(target, hooks());
    // A pt: junction of the graph is a node: give it its neighbours.
    const jn = resolved.kind === 'point' && M.ready ? nodeNear(resolved) : null;
    const record = jn && jn.kind === 'junction' ? G.nodeRecord(recordOf(jn)) : resolved;
    if (sig && sig.aborted) throw G.NavigateError('ABORTED', 'signal aborted', { target, reason: 'signal' });
    if (call < lastStarted) throw G.NavigateError('ABORTED', 'superseded before start', { target, reason: 'superseded' });
    const m = map();
    if (!m) throw G.NavigateError('NOT_READY', 'map not ready', { target });
    bind(m);
    lastStarted = call;
    if (active) abort('superseded');

    const c0 = m.getCenter(), z0 = m.getZoom(), from = { lat: c0.lat, lon: c0.lng, zoom: z0 };
    const zoom = arrivalZoom(record, o, m), reduced = reducedMotion();
    const distanceKm = G.haversineKm(from, record);
    let legs = [record], noteText;
    if (via === 'network') {
      const path = networkPath(here || from, record);
      if (path && path.length) legs = path.map((n, k) => k === path.length - 1 ? record : recordOf(n));
      else { via = 'arc'; noteText = 'network path unknown'; }
    }
    const legPlan = []; let prevPt = from, durationMs = 0;
    for (const leg of legs) {
      const km = G.haversineKm(prevPt, leg);
      const d = distanceKm < 0.001 ? 0 : G.flightDurationMs(km, speed, reduced) / (legs.length > 1 ? 2 : 1);
      legPlan.push({ leg, km, d: Math.round(d) }); durationMs += Math.round(d); prevPt = leg;
    }
    const s = ++seq;
    let rejectJob;
    const job = { seq: s, record: frozen(record), target, source, leg: null };
    const aborted = new Promise((_, rej) => { rejectJob = rej; });
    job.reject = rejectJob;
    aborted.catch(() => {});
    active = job;
    const onSig = () => { if (active === job) abort('signal'); };
    if (sig) sig.addEventListener('abort', onSig, { once: true });
    emit('navigate:start', { seq: s, target, record: job.record, from: { lat: from.lat, lon: from.lon, zoom: z0 }, via, speed, distanceKm, durationMs, source });
    try {
      let p = from;
      for (let k = 0; k < legPlan.length; k++) {
        const { leg, km, d } = legPlan[k], last = k === legPlan.length - 1;
        const legZoom = last ? zoom : Math.min(zoom, clampZ(z0, m));
        const peak = clampZ(G.altitudeToZoom(G.arcPeakAltitudeM(km, G.zoomToAltitudeM(m.getZoom(), p.lat), G.zoomToAltitudeM(legZoom, leg.lat)), (p.lat + leg.lat) / 2), m);
        const bearing = source === 'step' || via === 'network' ? Math.round(G.bearingDeg(p, leg) * 10) / 10 : null;
        await Promise.race([flyLeg(job, m, leg, legZoom, d, peak, bearing), aborted]);
        p = leg;
      }
      if (active !== job) await aborted;
      active = null;
      here = job.record;
      const arrival = { via, speed, distanceKm, durationMs, at: new Date().toISOString() };
      if (noteText) arrival.note = noteText;
      if (o.updateUrl !== false) writeUrl(record, zoom);
      const result = frozen(record, { arrival: Object.freeze(arrival) });
      emit('navigate:arrive', { seq: s, record: result, arrival: result.arrival, source });
      ui.show(result);
      return result;
    } finally {
      if (sig) sig.removeEventListener('abort', onSig);
    }
  }
  function navigate(target, opts) {
    const call = ++calls;
    return new Promise((res, rej) => setTimeout(() => run(target, opts || {}, call).then(res, rej), 0));
  }

  // ------------------------------------------------------------------ step (CONTRACT 2.2)
  function step(dir, opts) {
    return Promise.resolve().then(() => {
      const h = here;
      if (!h) throw G.NavigateError('UNKNOWN_TARGET', 'no current node: go to a node first');
      if (h.neighbours === null) throw G.NavigateError('UNKNOWN_TARGET', 'connections of ' + (h.name || h.id) + ' are unknown in this model (unknown, not none)', { target: h.id });
      if (!h.neighbours.length) throw G.NavigateError('UNKNOWN_TARGET', (h.name || h.id) + ' is known to have no connected nodes', { target: h.id });
      const m = map(), heading = m ? m.getBearing() : 0, want = ((dir < 0 ? heading + 180 : heading) % 360 + 360) % 360;
      const cands = h.neighbours.map(id => M.byKey.get(id)).filter(Boolean).map(n => {
        const b = G.bearingDeg(h, n), diff = Math.abs(((b - want) % 360 + 540) % 360 - 180);
        return { n, diff };
      }).sort((a, b) => a.diff - b.diff || (a.n.nid < b.n.nid ? -1 : a.n.nid > b.n.nid ? 1 : 0));
      if (!cands.length) throw G.NavigateError('UNKNOWN_TARGET', 'neighbours of ' + (h.name || h.id) + ' are not in the loaded model', { target: h.id });
      return navigate(recordOf(cands[0].n), Object.assign({}, opts || {}, { via: 'network', source: 'step' }));
    });
  }

  // ------------------------------------------------------------------ hand-off (CONTRACT 6)
  function handoff(opts) {
    opts = opts || {};
    const m = map(), app = opts.app === 'gridatlas' ? 'gridatlas' : 'pilot';
    const cfg = W.GRIDNAV_CONFIG || {};
    const base = opts.base || (app === 'pilot' ? cfg.pilotBase : cfg.gridatlasBase) || undefined;
    let lat, lon, zoom = null, node = null;
    if (m) { const c = m.getCenter(); lat = c.lat; lon = c.lng; zoom = m.getZoom(); }
    if (here && (lat == null || G.haversineKm({ lat, lon }, here) < 0.001)) { lat = here.lat; lon = here.lon; node = here.kind === 'point' ? null : here.id; }
    if (lat == null) throw G.NavigateError('NOT_READY', 'map not ready');
    return G.handoffUrl(app, { lat, lon, zoom, node, layers: opts.layers || 'all', mode: 'highway' }, base);
  }

  // ------------------------------------------------------------------ Highway mode (all grid layers on)
  const control = id => D.querySelector('input[data-layer-id="' + (W.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
  function setLayers(list) {
    const out = [];
    for (const k of list) for (const id of LAYER_MAP[k] || []) {
      const c = control(id);
      if (!c) { out.push({ id, ok: false }); continue; }
      if (!c.checked) c.click(); // the shell's own handler hydrates and shows the layer
      out.push({ id, ok: c.checked });
    }
    return out;
  }
  const highway = { on: false };
  function setHighway(onFlag, layers) {
    highway.on = !!onFlag;
    D.documentElement.classList.toggle('gridnav-highway', highway.on);
    if (highway.on) status.layers = setLayers(layers || G.LAYERS);
    ui.sync();
  }

  // ------------------------------------------------------------------ UI: one dock control + one sheet
  const ui = (() => {
    let btn = null, sheet = null, els = {};
    const el = (tag, attrs, text) => { const e = D.createElement(tag); for (const k in attrs || {}) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; };
    const WORDS = { BAD_TARGET: 'Not a place or node I can read.', OUT_OF_RANGE: 'That position is outside the map.',
      UNKNOWN_TARGET: 'Not found in this network model.', UNAVAILABLE: 'Postcode lookup is unavailable right now (unknown, not absent).',
      NOT_READY: 'Network still loading.', AMBIGUOUS: 'Several matches: pick one.' };
    function style() {
      if (D.getElementById('gridnav-style')) return;
      const s = el('style', { id: 'gridnav-style' });
      s.textContent = `
#gridnav-toggle{grid-area:1/4;position:static;box-sizing:border-box;width:100%;min-width:44px;height:44px;margin:0;padding:0 3px;border:1px solid #0ff6;border-radius:6px;background:#000c;color:#0ff;font:600 11px/1 system-ui,sans-serif;pointer-events:auto;touch-action:manipulation;cursor:pointer}
#gridnav-toggle.gridnav-float{position:fixed;left:max(8px,env(safe-area-inset-left,0px));bottom:calc(max(8px,env(safe-area-inset-bottom,0px)) + 100px);width:56px;z-index:10032}
#gridnav-toggle[aria-expanded=true],.gridnav-highway #gridnav-toggle{background:#033;border-color:#0ff}
#gridnav-sheet{position:fixed;left:max(8px,env(safe-area-inset-left,0px));bottom:calc(max(8px,env(safe-area-inset-bottom,0px)) + 100px);z-index:10033;box-sizing:border-box;width:min(340px,calc(100vw - 16px));max-height:calc(100dvh - 140px);overflow:auto;padding:10px;border:1px solid #0ff5;border-radius:10px;background:#000e;color:#cff;font:13px/1.35 system-ui,sans-serif;box-shadow:0 0 18px #0ff3}
#gridnav-sheet[hidden]{display:none}
#gridnav-sheet h2{margin:0 0 4px;font:700 12px/1.2 system-ui,sans-serif;letter-spacing:.08em;color:#0ff;display:flex;justify-content:space-between;align-items:center}
#gridnav-sheet .gn-honest{margin:0 0 8px;font-size:11px;color:#ffae00}
#gridnav-sheet form{display:flex;gap:6px;margin:6px 0}
#gridnav-sheet input[type=search]{flex:1;min-width:0;min-height:40px;padding:0 8px;border:1px solid #0ff5;border-radius:6px;background:#001;color:#e0ffff;font:14px system-ui,sans-serif}
#gridnav-sheet button{min-height:40px;min-width:44px;padding:0 10px;border:1px solid #0ff6;border-radius:6px;background:#012;color:#0ff;font:600 12px system-ui,sans-serif;cursor:pointer}
#gridnav-sheet .gn-row{display:flex;gap:6px;margin:6px 0}
#gridnav-sheet .gn-row button{flex:1}
#gridnav-sheet .gn-read{margin:6px 0;padding:6px 8px;border-left:2px solid #0ff;background:#0ff1;white-space:pre-line}
#gridnav-sheet .gn-msg{min-height:1.2em;margin:4px 0;color:#ffae00}
#gridnav-sheet ul{list-style:none;margin:4px 0;padding:0}
#gridnav-sheet li button{width:100%;text-align:left;margin:2px 0;font-weight:400}
#gridnav-sheet label{display:flex;gap:8px;align-items:center;min-height:40px}
#gridnav-sheet .gn-drone{width:100%;margin-top:6px;background:#033;border-color:#0ff}
`;
      D.head.appendChild(s);
    }
    function mount() {
      if (btn) return;
      style();
      btn = el('button', { id: 'gridnav-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'gridnav-sheet', title: 'Grid Highway (development preview)' }, 'HWY');
      sheet = el('section', { id: 'gridnav-sheet', role: 'dialog', 'aria-label': 'Grid Highway', hidden: '' });
      const h = el('h2', null, 'GRID HIGHWAY · preview');
      const x = el('button', { type: 'button', 'aria-label': 'Close Grid Highway' }, '×');
      h.appendChild(x);
      const honest = el('p', { class: 'gn-honest' }, HONESTY);
      const form = el('form', { role: 'search' });
      const input = el('input', { type: 'search', placeholder: 'Substation, node id, postcode, grid ref, lat, lon', 'aria-label': 'Go to node or place', autocomplete: 'off' });
      form.append(input, el('button', { type: 'submit' }, 'Go'));
      const row = el('div', { class: 'gn-row' });
      const prev = el('button', { type: 'button', 'data-gn': 'prev' }, '◀ Previous'), next = el('button', { type: 'button', 'data-gn': 'next' }, 'Next ▶');
      row.append(prev, next);
      const read = el('div', { class: 'gn-read', 'aria-live': 'polite' }, 'No node selected.');
      const msg = el('p', { class: 'gn-msg', role: 'status' });
      const list = el('ul');
      const lab = el('label'), hw = el('input', { type: 'checkbox' });
      lab.append(hw, el('span', null, 'Highway mode: all grid layers on'));
      const drone = el('button', { type: 'button', class: 'gn-drone' }, 'Open in Drone View (3D)');
      sheet.append(h, honest, form, row, read, msg, list, lab, drone);
      els = { input, read, msg, list, hw, prev, next };
      const dock = D.getElementById('g203-native-dock');
      if (dock) dock.appendChild(btn);
      else { // the compact dock may be built after this cartridge runs: float until it exists, then take its free slot
        btn.classList.add('gridnav-float'); D.body.appendChild(btn);
        waitFor(() => D.getElementById('g203-native-dock'), 20000).then(d => { if (d) { btn.classList.remove('gridnav-float'); d.appendChild(btn); } });
      }
      D.body.appendChild(sheet);
      btn.addEventListener('click', () => open(sheet.hidden));
      x.addEventListener('click', () => open(false));
      form.addEventListener('submit', e => { e.preventDefault(); go(input.value, 'go'); });
      prev.addEventListener('click', () => act(step(-1, { speed: 'hyper' })));
      next.addEventListener('click', () => act(step(+1, { speed: 'hyper' })));
      hw.addEventListener('change', () => setHighway(hw.checked));
      drone.addEventListener('click', () => { try { location.assign(handoff()); } catch (e) { say(e); } });
      sync();
    }
    function open(flag) { if (!sheet) return; sheet.hidden = !flag; btn.setAttribute('aria-expanded', String(!!flag)); if (flag) loadModel().catch(() => {}); }
    function say(e) {
      if (!els.msg) return;
      els.list.textContent = '';
      if (!e) { els.msg.textContent = ''; return; }
      if (e.code === 'ABORTED') { els.msg.textContent = ''; return; }
      els.msg.textContent = WORDS[e.code] || String(e.message || e);
      if (e.code === 'AMBIGUOUS' && Array.isArray(e.candidates)) {
        for (const c of e.candidates) {
          const b = el('button', { type: 'button' }, (c.name || c.id) + ' · ' + (c.kv ? c.kv + ' kV' : 'kV unknown'));
          b.addEventListener('click', () => act(navigate(c, { speed: 'hyper', source: 'go' })));
          const li = el('li'); li.appendChild(b); els.list.appendChild(li);
        }
      }
    }
    function act(p) { say(null); return p.catch(say); }
    function go(text, source) { if (String(text || '').trim()) act(navigate(String(text), { speed: 'hyper', source })); }
    function show(r) {
      if (!els.read) return;
      const ref = G.refOf(r.lat, r.lon, 10);
      const nb = r.neighbours === null ? 'unknown' : r.neighbours.length === 0 ? 'none known' : String(r.neighbours.length);
      els.read.textContent = (r.name || 'Unnamed') + '\n' + r.kind + ' · ' + (r.kv ? r.kv + ' kV' : 'kV unknown') +
        '\n' + r.lat.toFixed(5) + ', ' + r.lon.toFixed(5) + (ref ? ' · OS ' + ref + ' (Helmert, about 3.5 m)' : '') +
        '\nConnected nodes: ' + nb + '\nid ' + r.id + (r.source ? '\nSource: ' + r.source : '');
      sync();
    }
    function sync() {
      if (!els.hw) return;
      els.hw.checked = highway.on;
      const can = !!(here && here.neighbours && here.neighbours.length);
      els.prev.disabled = els.next.disabled = !can;
      els.prev.title = els.next.title = can ? '' : here && here.neighbours === null ? 'Connections unknown in this model' : 'Go to a connected node first';
    }
    return { mount, open, show, sync, say };
  })();

  // ------------------------------------------------------------------ incoming highway links (CONTRACT 6)
  function waitFor(test, ms) {
    return new Promise(resolve => {
      const t0 = Date.now();
      (function poll() { const v = test(); if (v || Date.now() - t0 > ms) resolve(v || null); else setTimeout(poll, 150); })();
    });
  }
  async function receive() {
    const q = new URLSearchParams(location.search);
    if (q.has('repd_ref')) return;
    const p = G.decodeParams(location.search);
    status.url = { node: p.node, lat: p.lat, lon: p.lon, zoom: p.zoom, layers: p.layers, mode: p.mode, failures: p.failures, source_app: q.get('source_app') };
    const wanted = p.node || p.mode === 'highway' || q.get('source_app') === 'pilot';
    if (!wanted || (!p.node && p.lat === null)) return;
    const m = await waitFor(() => { const x = map(); return x && x.loaded && x.loaded() && x; }, 30000);
    if (!m) { note('map not ready for incoming link'); return; }
    await waitFor(() => control('400'), 15000);
    if (p.mode === 'highway' || p.layers) setHighway(p.mode === 'highway' || highway.on, p.layers || G.LAYERS);
    const source = q.get('source_app') ? 'handoff' : 'url';
    const opts = { source, speed: 'hyper', updateUrl: true, zoom: p.zoom == null ? undefined : p.zoom };
    try { await navigate(p.node || { lat: p.lat, lon: p.lon }, opts); }
    catch (e) {
      if (p.node && p.lat !== null && e.code !== 'ABORTED') {
        note('node ' + p.node + ': ' + e.code + '; fell back to latitude/longitude');
        try { await navigate({ lat: p.lat, lon: p.lon }, opts); } catch (e2) { note(e2); }
      } else note(e);
    }
  }

  // ------------------------------------------------------------------ install
  const api = {
    version: '1', app: 'gridatlas', navigate, here: () => here, step, handoff, on, off, core: G,
    status: () => JSON.parse(JSON.stringify(status)), honesty: HONESTY, highway: flag => (flag === undefined ? highway.on : (setHighway(flag), highway.on))
  };
  Object.defineProperty(W, 'gridatlas', { value: Object.freeze(api), enumerable: true, configurable: false, writable: false });

  const start = () => { ui.mount(); loadModel().catch(() => {}); receive().catch(note); };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start, { once: true }); else setTimeout(start, 0);
})();
