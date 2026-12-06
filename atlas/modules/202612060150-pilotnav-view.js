/* SPDX-License-Identifier: Apache-2.0
   PILOTNAV V9.224 cartridge "pilotnav-view" (YAWRATE-29, M3 UI). Development only; production untouched.
   The one "Pilot + Navigation" control: a PILOT button and a DARK pill in the free cells of the existing compact
   dock (row 1: PILOT at column 3 above SUBS, DARK at column 4 above LAYERS, as UMBRA-63 asked; row 1 columns 2-3
   are tray children 4-5, absent in V9.223, and column 1 is the hidden Tools button), and a compact sheet with fly-to-anywhere, map/satellite/street, and the flight pad (turn, throttle,
   FAST, tilt, stop). It calls only the public APIs: __GRIDATLAS_PILOTNAV__.flight / basemap / screening and the
   SatNav panel's satnavSurvey. It owns no camera, no navigation state and no layers.
   ported_from: Ventusltd/cosmic@36b7d03197726a5393dd8b52fcff8a771fe6cd8e tools/explore/theme/pilot.js:324-334,
     :790-830 (FAST button, keys, flight pad) and pilot-goto.js (entry box).
   Phone rule (CONTRACT.md section 7): no two panels overlap. Below 700 px wide, opening PILOT closes the SatNav
   panel (its pins, destination, loop and GPS watch stay exactly as they are) and opening SatNav closes PILOT.
   Place names go to GridAtlas's own search box (one geocoder); coordinates and OS grid refs fly directly. */
(function () {
  'use strict';
  const D = document, W = window;
  const api = W.__GRIDATLAS_PILOTNAV__;
  if (!api || api.view) return;
  const NARROW = () => innerWidth < 700;
  const survey = () => D.querySelector('#satnav-compact')?.satnavSurvey || null;
  let open = false;

  const css = D.createElement('style');
  css.id = 'pilotnav-view-style';
  css.textContent = `
  #pilotnav-toggle{min-height:44px;min-width:44px;background:#081820ed;color:#e4f7f7;border:1px solid #367078;border-radius:6px;font:600 11px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
  #pilotnav-dark{min-height:44px;min-width:44px;background:#081820ed;color:#e4f7f7;border:1px solid #367078;border-radius:6px;font:600 11px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
  #g203-native-dock #pilotnav-toggle{grid-area:1/3;width:100%;height:44px;padding:0 3px;pointer-events:auto!important}
  #g203-native-dock #pilotnav-dark{grid-area:1/4;width:100%;height:44px;padding:0 3px;pointer-events:auto!important}
  body>#pilotnav-toggle,body>#pilotnav-dark{position:fixed;bottom:calc(var(--g203-dock-clearance,0px) + 60px);z-index:10031;padding:0 10px}
  body>#pilotnav-toggle{left:max(8px,env(safe-area-inset-left,0px))}
  body>#pilotnav-dark{left:calc(max(8px,env(safe-area-inset-left,0px)) + 76px)}
  #pilotnav-toggle[aria-expanded=true],#pilotnav-dark[aria-pressed=true]{border-color:#67f9ff;box-shadow:inset 0 0 0 1px #67f9ff}
  #pilotnav-toggle:focus-visible,#pilotnav-dark:focus-visible,#pilotnav-view :focus-visible{outline:2px solid white;outline-offset:-3px}
  #pilotnav-view{position:fixed;left:max(8px,env(safe-area-inset-left,0px));bottom:calc(max(8px,env(safe-area-inset-bottom,0px)) + 100px);z-index:10030;box-sizing:border-box;width:min(284px,calc(100vw - 16px));max-height:calc(100dvh - 180px);overflow:auto;display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding:4px;background:#081820ed;color:#e4f7f7;border:1px solid #367078;border-radius:6px;font:13px/1.3 system-ui,sans-serif;overscroll-behavior:contain}
  #pilotnav-view[hidden]{display:none!important}
  #pilotnav-view .pn-row{display:flex;gap:4px}
  #pilotnav-view .pn-row>*{flex:1 1 0;min-width:0!important;max-width:none!important;width:auto!important;margin:0!important}
  #pilotnav-view button,#pilotnav-view input{box-sizing:border-box;min-height:44px;border-radius:6px;font:inherit}
  #pilotnav-view button{background:#0c2630;color:#e4f7f7;border:1px solid #367078;padding:2px 4px;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none}
  #pilotnav-view button[aria-pressed=true]{border-color:#67f9ff;box-shadow:inset 0 0 0 1px #67f9ff}
  #pilotnav-view .pn-row>input{flex:3 1 0}
  #pilotnav-view input{background:#02101a;color:#e4f7f7;border:1px solid #367078;padding:0 8px;font-size:16px}
  #pilotnav-view .pn-status{min-height:1.3em;margin:0 2px;font-size:12px}
  #pilotnav-view .pn-caption{margin:0 2px;font-size:11px;color:#9cc}
  `;
  D.head.append(css);

  const toggle = D.createElement('button');
  toggle.type = 'button'; toggle.id = 'pilotnav-toggle'; toggle.textContent = 'PILOT';
  toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', 'pilotnav-view');
  toggle.setAttribute('aria-label', 'Pilot: fly to anywhere, basemap and flight controls');

  const darkPill = D.createElement('button');
  darkPill.type = 'button'; darkPill.id = 'pilotnav-dark'; darkPill.textContent = 'DARK';
  darkPill.setAttribute('aria-pressed', 'false');
  darkPill.setAttribute('aria-label', 'Dark grid: dim the basemap, glow the grid lines, focus 5 km round the map centre');

  const sheet = D.createElement('section');
  sheet.id = 'pilotnav-view'; sheet.hidden = true; sheet.setAttribute('aria-label', 'Pilot');
  sheet.innerHTML = `
    <form class="pn-row" id="pilotnav-goto" autocomplete="off">
      <input id="pilotnav-where" type="text" inputmode="text" enterkeyhint="go" aria-label="Fly to: latitude, longitude, OS grid reference or place" placeholder="lat, lon · TQ 300 800 · place">
      <button type="submit" id="pilotnav-go">Fly</button>
    </form>
    <div class="pn-row" role="group" aria-label="Basemap">
      <button type="button" data-pn-mode="map" aria-pressed="false">Map</button>
      <button type="button" data-pn-mode="satellite" aria-pressed="false">Satellite</button>
      <button type="button" data-pn-mode="street" aria-pressed="false">Street</button>
    </div>
    <div class="pn-row" role="group" aria-label="Flight">
      <button type="button" data-pn-turn="-1" aria-label="Turn left (hold)">⟲</button>
      <button type="button" data-pn-thr="1" aria-label="Faster">▲</button>
      <button type="button" data-pn-thr="-1" aria-label="Slower">▼</button>
      <button type="button" data-pn-turn="1" aria-label="Turn right (hold)">⟳</button>
    </div>
    <div class="pn-row" role="group" aria-label="Flight mode">
      <button type="button" id="pilotnav-fast" aria-pressed="false" aria-label="Fast mode: tap to step the speed level (off, 1, 2, 3)">FAST</button>
      <button type="button" id="pilotnav-tilt" aria-pressed="false">Tilt</button>
      <button type="button" id="pilotnav-stop">Stop</button>
    </div>
    <p class="pn-status" id="pilotnav-status" role="status" aria-live="polite"></p>
    <p class="pn-caption">Moves the map camera only: not a route. Distances are straight lines.</p>`;

  const $ = sel => sheet.querySelector(sel);
  const status = text => { $('#pilotnav-status').textContent = text || ''; };

  function mount() {
    const host = D.fullscreenElement || D.webkitFullscreenElement || D.body;
    const dock = D.getElementById('g203-native-dock');
    const want = dock && dock.isConnected ? dock : host;
    if (toggle.parentElement !== want) want.append(toggle);
    if (darkPill.parentElement !== want) want.append(darkPill);
    if (sheet.parentElement !== host) host.append(sheet);
    const rect = (dock && dock.isConnected ? dock : toggle).getBoundingClientRect();
    if (rect.height > 0) sheet.style.bottom = Math.max(8, Math.round(innerHeight - rect.top + 6)) + 'px';
  }
  function render() {
    const f = api.flight, b = api.basemap;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'PILOT ▴' : 'PILOT';
    const d = b?.darkState?.();
    darkPill.setAttribute('aria-pressed', String(Boolean(d?.on)));
    darkPill.textContent = d?.on ? 'DARK •' : 'DARK';
    if (b) for (const el of sheet.querySelectorAll('[data-pn-mode]')) el.setAttribute('aria-pressed', String(el.dataset.pnMode === b.get()));
    if (f) {
      const lv = f.fast();
      $('#pilotnav-fast').textContent = lv ? 'FAST ' + lv : 'FAST';
      $('#pilotnav-fast').setAttribute('aria-pressed', String(lv > 0));
      const m = W.__GRIDATLAS_V9_MAP__;
      if (m) $('#pilotnav-tilt').setAttribute('aria-pressed', String(m.getPitch() > 1));
    }
  }
  function setOpen(next) {
    open = Boolean(next);
    mount();
    sheet.hidden = !open;
    if (open && NARROW()) { const s = survey(); if (s?.isPanelOpen?.()) s.setPanelOpen(false); }
    if (!open) api.flight?.steer({ turn: 0 });
    render();
    D.dispatchEvent(new CustomEvent('pilotnav:view', { detail: { open } }));
  }

  toggle.addEventListener('click', () => setOpen(!open));
  darkPill.addEventListener('click', () => { api.basemap?.dark(); render(); });
  // Phone: opening SatNav closes PILOT (the panels would overlap). SatNav state is untouched either way.
  D.addEventListener('click', event => {
    if (open && NARROW() && event.target?.closest?.('#satnav-toggle')) setOpen(false);
  }, true);

  $('#pilotnav-goto').addEventListener('submit', event => {
    event.preventDefault();
    const f = api.flight;
    if (!f) { status('Pilot is still loading'); return; }
    const text = $('#pilotnav-where').value;
    const r = f.parseAnywhere(text);
    if (r.ok) {
      status('Flying to ' + r.label);
      f.flyTo(r.lat, r.lon, { source: 'pilotnav-goto', fast: 'auto' })
        .then(() => status(r.label + '. ' + r.note))
        .catch(reason => status(reason === 'cancelled' ? 'Flight stopped' : String(reason?.message || reason)));
      return;
    }
    if (r.kind === 'place') {
      const box = D.getElementById('search-input');
      if (!box) { status('GridAtlas search is not available'); return; }
      box.value = r.query;
      box.focus();
      box.dispatchEvent(new Event('input', { bubbles: true }));
      status('Choose a result in Search');
      return;
    }
    status(r.reason);
  });
  for (const el of sheet.querySelectorAll('[data-pn-mode]')) {
    el.addEventListener('click', () => { api.basemap?.set(el.dataset.pnMode); render(); });
  }
  for (const el of sheet.querySelectorAll('[data-pn-thr]')) {
    el.addEventListener('click', () => { api.flight?.throttle(Number(el.dataset.pnThr)); render(); });
  }
  for (const el of sheet.querySelectorAll('[data-pn-turn]')) {
    const go = event => { event.preventDefault(); api.flight?.steer({ turn: Number(el.dataset.pnTurn) }); };
    const end = () => api.flight?.steer({ turn: 0 });
    el.addEventListener('pointerdown', go);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) el.addEventListener(type, end);
    el.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') go(event); });
    el.addEventListener('keyup', end);
  }
  $('#pilotnav-fast').addEventListener('click', () => { const f = api.flight; if (f) f.setFast((f.fast() + 1) % 4); render(); });
  $('#pilotnav-tilt').addEventListener('click', () => {
    const m = W.__GRIDATLAS_V9_MAP__;
    api.flight?.tilt(m && m.getPitch() > 1 ? 0 : 45).then(render, () => render());
  });
  $('#pilotnav-stop').addEventListener('click', () => { api.flight?.stop(); api.flight?.setFast(0); render(); });
  // Keys only while focus is inside the sheet, so the map's own keyboard and the search box are never taken over.
  sheet.addEventListener('keydown', event => {
    if (event.target?.matches?.('input')) return;
    const f = api.flight;
    if (!f) return;
    const k = event.key.toLowerCase();
    if (k === 'f') { f.setFast(event.shiftKey ? 0 : (f.fast() + 1) % 4); render(); }
    else if (k === 'arrowup' || k === 'w') f.throttle(1);
    else if (k === 'arrowdown' || k === 's') f.throttle(-1);
    else if (k === 'arrowleft' || k === 'a') f.steer({ turn: -1 });
    else if (k === 'arrowright' || k === 'd') f.steer({ turn: 1 });
    else if (k === 'escape') { f.stop(); f.setFast(0); render(); }
    else return;
    event.preventDefault();
  });
  sheet.addEventListener('keyup', event => { if (/^(arrowleft|arrowright|a|d)$/i.test(event.key)) api.flight?.steer({ turn: 0 }); });

  for (const name of ['fast', 'basemap', 'arrive', 'camera', 'dark']) D.addEventListener('pilotnav:' + name, render);
  D.addEventListener('pilotnav:notice', event => status(event.detail?.text));

  api.extend('view', { open: () => setOpen(true), close: () => setOpen(false), isOpen: () => open });
  const tick = () => {
    mount();
    if (open && NARROW() && survey()?.isPanelOpen?.()) setOpen(false);
  };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', tick, { once: true }); else tick();
  setInterval(tick, 500);
})();
