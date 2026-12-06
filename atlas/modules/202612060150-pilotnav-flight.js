/* SPDX-License-Identifier: Apache-2.0
   PILOTNAV V9.224 cartridge "pilotnav-flight" (YAWRATE-29, M3). Development only; production untouched.
   The ONE camera authority (CONTRACT.md section 3, ORIENT-10, gridatlas@a80b760) plus Pilot flight, FAST and
   fly-to-anywhere as MapLibre camera operations. Creates window.__GRIDATLAS_PILOTNAV__ (frozen: version, ready, extend, camera, flight; v1.2 extend()).
   ported_from: Ventusltd/cosmic@36b7d03197726a5393dd8b52fcff8a771fe6cd8e tools/explore/theme/pilot.js:92,246-345,685-740
     (flyTo / FAST / steer behaviour) and pilot-goto.js (fly to anywhere). Pilot's canvas renderer is not ported.
   Logic lives in pinned, test-imported modules: tools/pilotnav/camera-lease.mjs, flight-model.mjs, anywhere.mjs
   (which import GridAtlas's own tools/satnav/place.mjs and vendored grid-distance-maths, and bng.mjs from
   globalgrid2050@9a12d0e byte-identical).
   Rules kept here:
   - Every camera write by this cartridge happens inside a lease and inside guarded(), so the map's own
     movestart/moveend for that write are never mistaken for another writer or a gesture.
   - A gesture (MapLibre event with originalEvent) takes a 'user' lease: a flight is cancelled ('cancelled').
   - Any other module moving the camera during a flight (search flyTo, Resume follow, asset framing) wins: the
     flight yields and rejects 'cancelled'. There is never a second writer racing this one.
   - A flight pauses SatNav follow through R02's own gesture route ('dragstart' -> pauseFollow; R02 is the only
     'dragstart' listener in the V9.223 composition). If follow is still on afterwards, the flight is refused.
     Arrival never resumes follow.
   - A running animation is stopped inside the lease before a flight starts (a80b760: no camera move inside another).
   - One MapLibre call per flight (flyTo arc / easeTo hop), short linear easeTo legs for FAST cruise: a few moveend
     events per second at most, never one per frame. prefers-reduced-motion: jumpTo. */
(function () {
  'use strict';
  if (window.__GRIDATLAS_PILOTNAV__) return;
  const D = document, W = window;
  const root = new URL('../../../', location.href);
  // CONTRACT v1.2 section 4: a frozen root; sub-APIs live in a private registry behind getters. camera and flight
  // are installed by this cartridge; basemap, screening and view attach once each through extend().
  const registry = Object.create(null);
  const EXTENDABLE = new Set(['basemap', 'screening', 'view']);
  let markReady;
  const ready = new Promise(resolve => { markReady = resolve; });
  function extend(name, sub) {
    if (!EXTENDABLE.has(name)) throw new Error(`PILOTNAV extend: unknown name ${name}`);
    if (name in registry) throw new Error(`PILOTNAV extend: ${name} already attached`);
    if (!sub || typeof sub !== 'object') throw new Error(`PILOTNAV extend: ${name} needs an object`);
    registry[name] = Object.freeze(sub);
    return registry[name];
  }
  const api = Object.freeze({
    version: 'v9.224',
    ready,
    extend,
    get camera() { return registry.camera; },
    get flight() { return registry.flight; },
    get basemap() { return registry.basemap; },
    get screening() { return registry.screening; },
    get view() { return registry.view; },
  });
  Object.defineProperty(W, '__GRIDATLAS_PILOTNAV__', { value: api, enumerable: false, configurable: false, writable: false });
  const emit = (name, detail) => D.dispatchEvent(new CustomEvent('pilotnav:' + name, { detail }));

  Promise.all([
    import(new URL('tools/pilotnav/camera-lease.mjs', root)),
    import(new URL('tools/pilotnav/flight-model.mjs', root)),
    import(new URL('tools/pilotnav/anywhere.mjs', root)),
  ]).then(([L, M, A]) => install(L, M, A)).catch(error => {
    console.error('[PILOTNAV] flight unavailable; GridAtlas camera unchanged', error);
    markReady(false);
  });

  function install(L, M, A) {
    const REDUCED = !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const LEG_S = 0.3;
    const survey = () => D.querySelector('#satnav-compact')?.satnavSurvey || null;
    const lease = L.createCameraLease({ onChange: () => emit('camera', { holder: holder() }) });
    const holder = () => lease.holder() ?? (survey()?.isFollowing?.() ? 'follow' : null);
    let map = null, writing = 0, mine = null, userLease = null, cs = null, fastLevel = 0, timeScale = 1;
    const input = { turn: 0, thr: 0 };
    const counters = { writes: 0, yielded: 0, gestures: 0, followPaused: 0 };

    function currentMap() {
      const m = W.__GRIDATLAS_V9_MAP__;
      if (m && m !== map && typeof m.on === 'function' && m.getLayer?.('l-sat')) {
        if (map) { try { map.off('movestart', onStart); map.off('moveend', onEnd); } catch (_) { /* replaced */ } }
        if (mine) lease.revoke('map-replaced');
        map = m;
        map.on('movestart', onStart);
        map.on('moveend', onEnd);
      }
      return map;
    }
    function guarded(fn) { writing++; try { counters.writes++; return fn(); } finally { writing--; } }
    function view(m) {
      return { heightPx: m.getContainer()?.clientHeight || innerHeight, minZoom: m.getMinZoom(), maxZoom: m.getMaxZoom(), maxPitch: m.getMaxPitch() };
    }
    function pose(m) {
      const c = m.getCenter();
      return { lng: c.lng, lat: c.lat, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() };
    }

    function onStart(event) {
      if (writing) return;
      if (event && event.originalEvent) {
        counters.gestures++;
        if (!userLease || !lease.holds(userLease)) userLease = lease.acquire('user');
        return;
      }
      if (mine && lease.holds(mine.lease)) { counters.yielded++; lease.revoke('external'); }
    }
    function onEnd() {
      if (writing) return;
      // moveend can fire synchronously from another writer's stop() (a80b760); decide after that writer's movestart.
      queueMicrotask(() => {
        if (!map || map.isMoving()) return;
        if (userLease && lease.holds(userLease)) { lease.release(userLease); userLease = null; }
        if (mine && lease.holds(mine.lease)) {
          // Arrived only if the camera is where this write sent it. A stop() by a touch/mousedown or by another
          // module ends the animation early with a moveend and no movestart of its own: that is a cancel.
          if (reached(mine.expect)) mine.next(); else { counters.yielded++; lease.revoke('interrupted'); }
        }
      });
    }
    function reached(want) {
      if (!want || !map) return true;
      const c = map.getCenter(), dl = Math.abs(((c.lng - want.lng) % 360 + 540) % 360 - 180);
      return dl < 1e-6 && Math.abs(c.lat - want.lat) < 1e-6 && Math.abs(map.getZoom() - want.zoom) < 1e-3
        && Math.abs(map.getPitch() - want.pitch) < 1e-2;
    }
    const expectOf = (center, zoom, pitch) => ({ lng: center[0], lat: center[1], zoom, pitch });

    function pauseFollow() {
      const s = survey();
      if (!s?.isFollowing?.()) return true;
      map.fire('dragstart'); // R02's own pauseFollow route; "Resume follow" stays explicit
      counters.followPaused++;
      return !s.isFollowing();
    }

    // Take the camera for this cartridge. Returns the record or a reason string.
    function take(kind, onCancel) {
      const m = currentMap();
      if (!m) return 'map not ready';
      let record = null;
      const l = lease.acquire('flight', { onRevoke: reason => { if (mine === record) mine = null; if (record) record.cancel(reason); } });
      if (!l) return 'camera busy';
      if (m.isMoving()) guarded(() => m.stop());
      if (!pauseFollow()) { lease.release(l); return 'SatNav is following GPS: pause it first'; }
      record = { kind, lease: l, cancel: onCancel, next: () => {} };
      mine = record;
      return record;
    }
    function finish(record) { if (mine === record) mine = null; lease.release(record.lease); }

    function flyTo(lat, lon, opts = {}) {
      return new Promise((resolve, reject) => {
        const m = currentMap();
        if (!m) { reject(new Error('map not ready')); return; }
        let plan;
        try { plan = M.planFlight(pose(m), { lat: Number(lat), lon: Number(lon) }, opts, view(m)); }
        catch (error) { reject(error); return; }
        const info = { lat: plan.end.lat, lon: plan.end.lng, source: opts.source ? String(opts.source) : '', id: opts.id ?? null };
        cs = null;
        const record = take('fly', () => reject('cancelled'));
        if (typeof record === 'string') { reject(record === 'camera busy' ? 'cancelled' : new Error(record)); return; }
        record.next = () => { finish(record); emit('arrive', info); resolve({ lat: info.lat, lon: info.lon }); };
        emit('depart', info);
        const camera = { ...plan.camera, duration: Math.max(0, Math.round(plan.camera.duration / timeScale)) };
        record.expect = expectOf(camera.center, camera.zoom, camera.pitch);
        if (opts.instant || REDUCED) {
          guarded(() => m.jumpTo({ center: camera.center, zoom: camera.zoom, bearing: camera.bearing, pitch: camera.pitch }));
          record.next();
        } else guarded(() => m[plan.method](camera));
      });
    }

    // Fly to a substation chosen elsewhere (M2's postcode/town substation search, an asset row). Accepts
    // {lat, lon} or a GeoJSON feature/geometry; a polygon is reduced with the neon engine's own
    // measure.representativePoint (no new geodesy). No coordinate -> refused, never a guessed point.
    // On arrival the screening card opens if M4's screening is attached (it never moves the camera).
    function flyToSubstation(sub = {}, opts = {}) {
      let lat = Number(sub.lat ?? sub.latitude), lon = Number(sub.lon ?? sub.lng ?? sub.longitude);
      const geometry = sub.geometry || (sub.type === 'Point' || sub.type === 'Polygon' || sub.type === 'MultiPolygon' ? sub : null);
      if (!(Number.isFinite(lat) && Number.isFinite(lon)) && geometry) {
        const p = W.__GRIDATLAS_NEON_LINKS__?.measure?.representativePoint?.(geometry)
          ?? (geometry.type === 'Point' ? geometry.coordinates : null);
        if (Array.isArray(p)) { lon = Number(p[0]); lat = Number(p[1]); }
      }
      if (!(Number.isFinite(lat) && Number.isFinite(lon))) return Promise.reject(new Error('This substation has no coordinate; the map was not moved'));
      const props = sub.properties || {};
      const name = sub.name || props.name || 'Substation (name not recorded)';
      const id = sub.id ?? props.id ?? null;
      const { card = true, ...flight } = opts;
      return flyTo(lat, lon, { zoom: 16, fast: 'auto', ...flight, source: sub.source || 'substation', id }).then(at => {
        if (card && registry.screening?.openCard) { try { registry.screening.openCard(at.lat, at.lon); } catch (error) { console.error('[PILOTNAV] screening card', error); } }
        emit('substation', { lat: at.lat, lon: at.lon, name, id, source: sub.source || 'substation' });
        return { ...at, name, id };
      });
    }

    function cruiseRecord() { return mine && mine.kind === 'cruise' && lease.holds(mine.lease) ? mine : null; }
    function startCruise() {
      if (cruiseRecord()) return true;
      const m = currentMap();
      if (!m) return false;
      const record = take('cruise', () => { cs = null; emit('fast', { level: fastLevel, speed: 0 }); });
      if (typeof record === 'string') { emit('notice', { text: record }); return false; }
      const p = pose(m);
      cs = { ...p, speed: 0, cruise: 0, fast: fastLevel, homeZoom: p.zoom, settle: false };
      if (fastLevel) cs = M.applyFast({ ...cs, fast: 0 }, fastLevel);
      record.next = () => leg(record);
      leg(record);
      return true;
    }
    function leg(record) {
      if (mine !== record || !lease.holds(record.lease) || !cs) return;
      const next = M.cruiseLeg(cs, LEG_S * timeScale, input, view(map));
      if (next.speed < 0.5 && next.cruise === 0 && !next.settle && !input.turn && !input.thr) { cs = null; finish(record); return; }
      cs = next;
      record.expect = expectOf([cs.lng, cs.lat], cs.zoom, cs.pitch);
      guarded(() => map.easeTo({ center: [cs.lng, cs.lat], zoom: cs.zoom, bearing: cs.bearing, pitch: cs.pitch, duration: LEG_S * 1000, easing: t => t }));
    }

    function stop() {
      const m = currentMap();
      input.turn = input.thr = 0;
      if (mine && lease.holds(mine.lease)) {
        const record = mine;
        if (m?.isMoving()) guarded(() => m.stop());
        lease.revoke('stop');
        if (record.kind === 'cruise') cs = null;
      }
    }
    function setFast(level) {
      fastLevel = Math.max(0, Math.min(3, Math.round(Number(level) || 0)));
      if (cs) cs = M.applyFast(cs, fastLevel);
      if (fastLevel > 0) startCruise();
      emit('fast', { level: fastLevel });
      return fastLevel;
    }
    function throttle(step) {
      if (!startCruise() || !cs) return 0;
      const vmax = M.FAST_MPS[fastLevel];
      cs = { ...cs, cruise: Math.max(0, Math.min(vmax, cs.cruise + Math.sign(Number(step) || 0) * Math.max(15, vmax / 9))) };
      return cs.cruise;
    }
    function steer({ turn = 0 } = {}) {
      input.turn = Math.max(-1, Math.min(1, Number(turn) || 0));
      if (input.turn) startCruise();
    }
    function tilt(deg) {
      const m = currentMap();
      if (!m) return Promise.reject(new Error('map not ready'));
      const pitch = Math.max(0, Math.min(m.getMaxPitch(), Number(deg) || 0));
      if (cs && cruiseRecord()) { cs = { ...cs, pitch }; return Promise.resolve({ pitch }); }
      return new Promise((resolve, reject) => {
        const record = take('tilt', () => reject('cancelled'));
        if (typeof record === 'string') { reject(record === 'camera busy' ? 'cancelled' : new Error(record)); return; }
        record.next = () => { finish(record); resolve({ pitch }); };
        const c = m.getCenter();
        record.expect = expectOf([c.lng, c.lat], m.getZoom(), pitch);
        if (REDUCED) { guarded(() => m.jumpTo({ pitch })); record.next(); }
        else guarded(() => m.easeTo({ pitch, duration: Math.round(400 / timeScale) }));
      });
    }

    const camera = Object.freeze({
      acquire: (owner, opts) => lease.acquire(owner, opts),
      release: token => lease.release(token),
      holder,
    });
    const flight = Object.freeze({
      flyTo, flyToSubstation, stop, setFast, tilt, throttle, steer,
      fast: () => fastLevel,
      parseAnywhere: A.parseAnywhere,
      debug: () => ({ holder: holder(), kind: mine?.kind ?? null, fast: fastLevel, speed: cs ? cs.speed : 0, cruise: cs ? cs.cruise : 0,
        following: Boolean(survey()?.isFollowing?.()), ...counters }),
      get _timeScale() { return timeScale; },
      set _timeScale(v) { timeScale = Math.max(0.1, Math.min(50, Number(v) || 1)); },
    });
    registry.camera = camera;
    registry.flight = flight;
    setInterval(currentMap, 1000);
    currentMap();
    markReady(true);
    emit('ready', { version: api.version });
  }
})();
