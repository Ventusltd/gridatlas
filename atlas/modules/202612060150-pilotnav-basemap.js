/* SPDX-License-Identifier: Apache-2.0
   PILOTNAV V9.224 cartridge "pilotnav-basemap" (YAWRATE-29, M3). Development only; production untouched.
   Map / satellite / street, as Pilot's MAP / SAT / STREET modes, on the ONE GridAtlas map. No camera call here:
   zoom, centre, bearing and pitch are unchanged by a mode switch (CONTRACT.md section 3).
   ported_from: Ventusltd/cosmic@36b7d03197726a5393dd8b52fcff8a771fe6cd8e tools/explore/theme/pilot-modes.js
     (three modes and their credits). Pilot's canvas tile cache and hillshade are not ported.
   Reused, not duplicated (photon rule):
   - map = the shell's own dark style (atlas-v9 ventus-corev8engine.js, unchanged);
   - satellite = the shell's own 'l-sat' layer and 'sat-s' Esri World Imagery source (the same layer the shell's
     Basemap radio switches); no second imagery source is added;
   - street = one OpenStreetMap standard raster source + layer, inserted directly above 'l-sat', so it sits below
     every GridAtlas data layer. STREET is a street map, not street-level photography.
   The shell's own Basemap radios (name=bm / bm-fs) stay in step both ways. get() reads the layers' real
   visibility, so it stays true whoever changed them. Credits are shown while each basemap is visible.
   DARK (v9.224, owner request relayed by UMBRA-63): an overlay over whichever basemap is on, not a fourth mode.
   ported_from: Ventusltd/cosmic tools/explore/theme/pilot-dark.js (UMBRA-63, uncommitted at a3b0a06): dimmed ground,
   band-coloured glow under each GridAtlas line layer (its own colour, so GRID_CONFIG's bands), and a 1/2/5/10 km
   focus vignette round the map centre. MapLibre equivalent: raster-saturation -1 / raster-brightness-max 0.25 on
   the satellite and street rasters, one blurred line layer under each visible GridAtlas line layer, and one fill
   layer (world minus a geodesic circle from the vendored grid-distance-maths geodesicCircle). No camera call; no
   layer switched on or off; the state is in the URL hash (#dark=<km>) through replaceState, which fires no
   hashchange. Not ported: speed-widened radius, wireframe ground, effects. */
(function () {
  'use strict';
  const D = document, W = window;
  const api = W.__GRIDATLAS_PILOTNAV__;
  if (!api || api.basemap) return;
  const STREET_SOURCE = 'pilotnav-street', STREET_LAYER = 'pilotnav-street';
  const CREDIT = {
    satellite: 'Imagery: Esri, Maxar, Earthstar Geographics',
    street: '© OpenStreetMap contributors',
  };
  const MODES = Object.freeze(['map', 'satellite', 'street']);
  const DARK_KM = Object.freeze([1, 2, 5, 10]);
  const GLOW = 'pilotnav-dark-glow-', MASK = 'pilotnav-dark-mask';
  let map = null, dark = null, geodesicCircle = null, glowTimer = 0;
  import(new URL('tools/satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs', new URL('../../../', location.href)))
    .then(g => { geodesicCircle = g.geodesicCircle; if (dark) updateMask(); })
    .catch(error => console.error('[PILOTNAV] DARK focus ring unavailable', error));

  const style = D.createElement('style');
  style.textContent = '#pilotnav-basemap-credit{position:fixed;right:max(6px,env(safe-area-inset-right,0px));top:max(4px,env(safe-area-inset-top,0px));z-index:10028;max-width:calc(100vw - 12px);padding:1px 6px;border-radius:4px;background:#000a;color:#cfe;font:11px/1.4 system-ui,sans-serif;pointer-events:none}#pilotnav-basemap-credit[hidden]{display:none}';
  D.head.append(style);
  const credit = D.createElement('div');
  credit.id = 'pilotnav-basemap-credit';
  credit.hidden = true;

  function currentMap() {
    const m = W.__GRIDATLAS_V9_MAP__;
    if (m && typeof m.getLayer === 'function' && m.getLayer('l-sat')) {
      if (m !== map) {
        const wasDark = dark && dark.km;
        if (dark) setDark(false);
        map = m; ensureStreet(m);
        if (wasDark) setDark(true, wasDark);
      }
      return map;
    }
    return null;
  }
  function ensureStreet(m) {
    if (!m.getSource(STREET_SOURCE)) {
      m.addSource(STREET_SOURCE, {
        type: 'raster', tileSize: 256, maxzoom: 19,
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        attribution: CREDIT.street,
      });
    }
    if (!m.getLayer(STREET_LAYER)) {
      const layers = m.getStyle().layers || [];
      const above = layers[layers.findIndex(layer => layer.id === 'l-sat') + 1];
      m.addLayer({ id: STREET_LAYER, type: 'raster', source: STREET_SOURCE, layout: { visibility: 'none' } }, above ? above.id : undefined);
    }
  }
  const visible = (m, id) => Boolean(m.getLayer(id)) && m.getLayoutProperty(id, 'visibility') === 'visible';

  function get() {
    const m = currentMap();
    if (!m) return 'map';
    if (visible(m, STREET_LAYER)) return 'street';
    if (visible(m, 'l-sat')) return 'satellite';
    return 'map';
  }
  function syncRadios(mode) {
    const value = mode === 'satellite' ? 'sat' : 'dark';
    for (const input of D.querySelectorAll('input[name="bm"],input[name="bm-fs"]')) input.checked = input.value === value;
  }
  function showCredit() {
    const mode = get();
    const host = D.fullscreenElement || D.webkitFullscreenElement || D.body;
    if (credit.parentElement !== host) host.append(credit);
    credit.textContent = CREDIT[mode] || '';
    credit.hidden = !CREDIT[mode];
  }
  function set(mode) {
    if (!MODES.includes(mode)) { console.warn('[PILOTNAV] unknown basemap', mode); return get(); }
    const m = currentMap();
    if (!m) return get();
    m.setLayoutProperty('l-sat', 'visibility', mode === 'satellite' ? 'visible' : 'none');
    m.setLayoutProperty(STREET_LAYER, 'visibility', mode === 'street' ? 'visible' : 'none');
    syncRadios(mode);
    showCredit();
    D.dispatchEvent(new CustomEvent('pilotnav:basemap', { detail: { mode: get() } }));
    return get();
  }
  // The shell's own radio switched the basemap: street goes away, as the shell knows only dark / satellite.
  D.addEventListener('change', event => {
    const t = event.target;
    if (!t || (t.name !== 'bm' && t.name !== 'bm-fs')) return;
    const m = currentMap();
    if (m && m.getLayer(STREET_LAYER)) m.setLayoutProperty(STREET_LAYER, 'visibility', 'none');
    queueMicrotask(() => { showCredit(); D.dispatchEvent(new CustomEvent('pilotnav:basemap', { detail: { mode: get() } })); });
  });


  // ---- DARK overlay
  const RASTERS = () => ['l-sat', STREET_LAYER];
  function dataLines(m) {
    return (m.getStyle().layers || []).filter(l => l.type === 'line' && !l.id.startsWith('pilotnav-')
      && typeof l.source === 'string' && l.source.startsWith('src-') && !l.source.startsWith('src-radius'));
  }
  function syncGlow() {
    const m = map;
    if (!m || !dark) return;
    const lines = dataLines(m), want = new Set();
    for (const l of lines) {
      const id = GLOW + l.id;
      want.add(id);
      const vis = m.getLayoutProperty(l.id, 'visibility') === 'none' ? 'none' : 'visible';
      if (m.getLayer(id)) { if (m.getLayoutProperty(id, 'visibility') !== vis) m.setLayoutProperty(id, 'visibility', vis); continue; }
      const w = m.getPaintProperty(l.id, 'line-width');
      const glow = { id, type: 'line', source: l.source, layout: { visibility: vis, 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': m.getPaintProperty(l.id, 'line-color') ?? '#67f9ff', 'line-width': typeof w === 'number' ? w * 3 + 2 : 6, 'line-blur': 4, 'line-opacity': 0.5 } };
      if (l['source-layer']) glow['source-layer'] = l['source-layer'];
      if (l.filter) glow.filter = l.filter;
      if (Number.isFinite(l.minzoom)) glow.minzoom = l.minzoom;
      if (Number.isFinite(l.maxzoom)) glow.maxzoom = l.maxzoom;
      try { m.addLayer(glow, l.id); dark.glow.add(id); } catch (error) { /* a layer the glow cannot mirror stays as it is */ }
    }
    for (const id of [...dark.glow]) if (!want.has(id)) { if (m.getLayer(id)) m.removeLayer(id); dark.glow.delete(id); }
  }
  const onStyle = () => { clearTimeout(glowTimer); glowTimer = setTimeout(syncGlow, 250); };
  function updateMask() {
    const m = map;
    if (!m || !dark || !geodesicCircle) return;
    const c = m.getCenter();
    const hole = geodesicCircle(c.lng, c.lat, dark.km, 96).reverse();
    const data = { type: 'Feature', properties: {}, geometry: { type: 'Polygon',
      coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]], hole] } };
    if (m.getSource(MASK)) { m.getSource(MASK).setData(data); return; }
    m.addSource(MASK, { type: 'geojson', data });
    const first = (m.getStyle().layers || []).find(l => typeof l.source === 'string' && l.source.startsWith('gridatlas-satnav'));
    m.addLayer({ id: MASK, type: 'fill', source: MASK, paint: { 'fill-color': '#000', 'fill-opacity': 0.55 } }, first ? first.id : undefined);
  }
  function writeHash(km) {
    const params = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (km) params.set('dark', String(km)); else params.delete('dark');
    const hash = params.toString();
    history.replaceState(history.state, '', location.pathname + location.search + (hash ? '#' + hash : ''));
  }
  function setDark(on, km) {
    const m = currentMap();
    if (!m) return darkState();
    if (on) {
      const k = DARK_KM.includes(Number(km)) ? Number(km) : (dark ? dark.km : 5);
      if (!dark) {
        dark = { km: k, glow: new Set(), saved: {} };
        for (const id of RASTERS()) if (m.getLayer(id)) {
          dark.saved[id] = [m.getPaintProperty(id, 'raster-saturation'), m.getPaintProperty(id, 'raster-brightness-max')];
          m.setPaintProperty(id, 'raster-saturation', -1);
          m.setPaintProperty(id, 'raster-brightness-max', 0.25);
        }
        m.on('moveend', updateMask);
        m.on('styledata', onStyle);
        syncGlow();
      } else dark.km = k;
      updateMask();
      writeHash(k);
    } else if (dark) {
      const d = dark;
      dark = null;
      clearTimeout(glowTimer);
      m.off('moveend', updateMask);
      m.off('styledata', onStyle);
      for (const id of d.glow) if (m.getLayer(id)) m.removeLayer(id);
      if (m.getLayer(MASK)) m.removeLayer(MASK);
      if (m.getSource(MASK)) m.removeSource(MASK);
      for (const [id, [sat, bright]] of Object.entries(d.saved)) if (m.getLayer(id)) {
        m.setPaintProperty(id, 'raster-saturation', sat ?? 0);
        m.setPaintProperty(id, 'raster-brightness-max', bright ?? 1);
      }
      writeHash(null);
    }
    D.documentElement.toggleAttribute('data-pilotnav-dark', Boolean(dark));
    const state = darkState();
    D.dispatchEvent(new CustomEvent('pilotnav:dark', { detail: state }));
    return state;
  }
  const darkState = () => ({ on: Boolean(dark), km: dark ? dark.km : null, glowLayers: dark ? dark.glow.size : 0 });
  const fromHash = () => { const k = Number(new URLSearchParams(location.hash.replace(/^#/, '')).get('dark')); return DARK_KM.includes(k) ? k : null; };

  api.extend('basemap', {
    modes: () => [...MODES], set, get, credit: mode => CREDIT[mode] || null,
    dark: (on, km) => setDark(on === undefined ? !dark : Boolean(on), km), darkState, darkRadii: () => [...DARK_KM],
  });
  let hashApplied = false;
  setInterval(() => {
    if (!currentMap()) return;
    showCredit();
    if (!hashApplied) { hashApplied = true; const k = fromHash(); if (k && !dark) setDark(true, k); }
  }, 1000);
})();
