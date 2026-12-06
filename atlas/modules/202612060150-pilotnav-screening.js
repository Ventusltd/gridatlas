/* SPDX-License-Identifier: Apache-2.0
 * pilotnav-screening, development V9.224 generation 202612060150 (UTC). Owner M4 ISOKERAUNIC-24. NOT promoted.
 * Lightning proximity screening + vicinity readout for the combined Pilot + Navigation view. Never moves the camera.
 *
 * Source of truth (nothing re-implemented here; all distances come from code GridAtlas already ships):
 *  - lightning context: Ventusltd/ventus-grid-engine@69b4e88c8464f0310bd67e47ec83ee8afa9e1921
 *    engine/lightning-click-context.js:76-135 (vendored byte-identical, tools/pilotnav/vendor/...), called exactly as
 *    Ventusltd/gridatlas@f944f8d atlas/labs/lightning-grid/app.mjs:9-21 (sources) and :196-204 (selectFlash options,
 *    six substations at the selected minimum kV, radius on solar only), UI choices index.html:76-79.
 *  - flashes: uk-lightning-overlay 202610291043 public handle __GRIDATLAS_MODULES__.ukLightning (line 400); this
 *    cartridge never fetches the lightning feed.
 *  - vicinity: neon engine __GRIDATLAS_NEON_LINKS__.measure.nearestSubstations / .distanceKm
 *    (atlas/modules/202612020205-secondary-neon-engine.js:3656, :3798-3826, :3869).
 *  - layers: only through the shell controls input[data-layer-id] (ids 'subs', '132', 'ukpn_secondary', 'solar':
 *    20261204-kuiper-ukpn-retry-native-viewport.js:876, :1059, :1198; REPD ids ventus-grid-engine deeplink/contract.js:51).
 * ported_from (behaviour only, no code copied): Ventusltd/cosmic@36b7d03 tools/explore/theme/pilot-lightning.js:358-375
 *   (tap -> nearest substations with distance + bearing), pilot-vicinity.js:155-224 (vicinity bands, explicit states).
 * Truth rules: optical flashes are not ground strikes; straight-line only; unknown is never zero.
 */
(() => {
  'use strict';
  const GEN = '202612060150';
  const root = new URL('../../../', location.href);
  const W = window, D = document;
  const NS = (W.__GRIDATLAS_MODULES__ = W.__GRIDATLAS_MODULES__ || {});
  if (NS.pilotnavScreening) return;
  // gridatlas@f944f8d atlas/labs/lightning-grid/app.mjs:19-22, verbatim sources. Substations are read from the shell's
  // own copy (same file the lab reads from main and the neon engine reads: data/grid_substations.geojson).
  const SUBSTATIONS = new URL('data/grid_substations.geojson', D.baseURI).href;
  // M5 GANTRY-91 pin (was pipelinenews@main, a moving ref): the eight partitions at the commit that last changed them,
  // each verified by sha256 before use. Byte-identical to main at f5e47cd (2026-12-05). A mismatch is an issue (PARTIAL).
  const SOLAR_COMMIT = '704a3c247ae58866533169488b9be7c4f920b73b';
  const SOLAR_PREFIX = 'https://raw.githubusercontent.com/Ventusltd/pipelinenews/' + SOLAR_COMMIT + '/data/atlas/202608261927-atlas-solar-partition-v9-1-';
  const SOLAR_SHA256 = ['2c66e688e0966d0c8907f31d48811a86a34605c266c5bae11ec4468ae92ccf86', '4b07ae35614e386c4160b9f0139ed6c6de5d749f0359e40b2fb006c4a62e6f45',
    'b51bd20c614a779ce9926947444b19e3e048d6d9a6c579f36e93e3ea824e06a9', '7d3fff522ceca3a8f71568a44d9b9e51cc9acd958312bc154663de5d7ab9f512',
    '067e74aac181909807e9383d7a316f8ef602fb4a339a1f6365416fa9d2d6a107', 'e252687e29d7d2450f2e0fac3c27ed14bc760897cdd6676697c69830898a19c8',
    'f557f0e54aea75c5fd29527a9a15bcabfc261c87d6e82087604c18ca5c556c70', 'bf9d31c63334b1525d1d5a9672fb093f38716278e33a21f7837f4188c5ee35de'];
  const solarURLs = Array.from({ length: 8 }, (_, i) => SOLAR_PREFIX + String(i + 1).padStart(3, '0') + '.geojson');
  const PINNED = new Map(solarURLs.map((u, i) => [u, SOLAR_SHA256[i]]));
  const LAYER_BUTTONS = [['subs', 'Grid substations'], ['132', '132 kV lines'], ['ukpn_secondary', 'UKPN secondary'], ['solar', 'REPD solar']];

  const S = { schema: 'gridatlas.pilotnav.screening-cartridge.v1', generation: GEN, attached: false, core: null, assets: null,
    loading: null, serial: 0, card: null, last: null, errors: [], radiusKm: 20, minimumKv: 132 };
  const core = () => S.core || (S.core = import(new URL('tools/pilotnav/screening.mjs', root).href));
  const note = e => { S.errors.push(String(e && e.message || e)); if (S.errors.length > 20) S.errors.shift(); };
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const map = () => W.__GRIDATLAS_V9_MAP__ || null;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function downloadJSON(url) { // app.mjs:43-50
    const c = new AbortController(), t = setTimeout(() => c.abort(), 20000);
    try {
      const want = PINNED.get(url);
      if (!want) { const r = await fetch(url, { cache: 'no-store', signal: c.signal }); if (!r.ok) throw Error('HTTP ' + r.status); return await r.json(); }
      // M5: the shell's streaming-parquet-bridge (202609241251) rewrites every window.fetch of a *.geojson basename into
      // a DuckDB partition query, so a pinned external partition would never be fetched as bytes. XHR is not wrapped.
      const buf = await new Promise((ok, no) => {
        const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer'; x.timeout = 20000;
        x.onload = () => x.status === 200 ? ok(x.response) : no(Error('HTTP ' + x.status));
        x.onerror = () => no(Error('network error')); x.ontimeout = () => no(Error('timeout'));
        c.signal.addEventListener('abort', () => { x.abort(); no(Error('aborted')); }, { once: true }); x.send();
      });
      const got = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), b => b.toString(16).padStart(2, '0')).join('');
      if (got !== want) throw Error('sha256 mismatch for pinned solar partition');
      return JSON.parse(new TextDecoder().decode(buf));
    }
    finally { clearTimeout(t); }
  }
  function features(data) { // app.mjs:51-55
    if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) return data.features;
    if (Array.isArray(data?.features)) return data.features;
    throw Error('Not a GeoJSON feature collection');
  }
  async function screening() { // app.mjs:56-82: one index, partial loads retried on the next request
    if (S.loading) return S.loading;
    S.loading = (async () => {
      const M = await core();
      const settled = await Promise.allSettled([downloadJSON(SUBSTATIONS), ...solarURLs.map(downloadJSON)]);
      let subs = [], solar = [], issues = [];
      if (settled[0].status === 'fulfilled') { try { subs = features(settled[0].value); } catch (e) { issues.push('Substation source shape: ' + e.message); } }
      else issues.push('Substation source unavailable: ' + settled[0].reason.message);
      for (let i = 1; i < settled.length; i++) {
        const x = settled[i];
        if (x.status === 'fulfilled') { try { solar.push(...features(x.value)); } catch (e) { issues.push('Solar partition ' + i + ': ' + e.message); } }
        else issues.push('Solar partition ' + i + ' unavailable: ' + x.reason.message);
      }
      return M.createScreening({ substations: subs, solarProjects: solar, issues });
    })();
    try { const s = await S.loading; if (s.issues.length) S.loading = null; return s; }
    catch (e) { S.loading = null; throw e; }
  }

  // ---- public API (CONTRACT section 4 screening, plus lightningContext / card / layers: REQUEST to SEXTANT-71) ----
  async function lightningNear(lat, lon, opts) {
    const M = await core();
    return M.flashesNear(NS.ukLightning || null, lat, lon, opts);
  }
  async function vicinity(lat, lon, { waitMs = 4000 } = {}) {
    const M = await core();
    const t0 = Date.now();
    let link = W.__GRIDATLAS_NEON_LINKS__;
    while ((!link || !Array.isArray(link.substations) || !link.substations.length) && Date.now() - t0 < waitMs) {
      await sleep(250); link = W.__GRIDATLAS_NEON_LINKS__;
    }
    return M.vicinityFrom(link || null, lat, lon);
  }
  async function lightningContext(flash, { radiusKm = S.radiusKm, minimumKv = S.minimumKv } = {}) {
    const s = await screening();
    return s.lightningContext(flash, { radiusKm, minimumKv });
  }
  function layerIds() { return LAYER_BUTTONS.map(([id, label]) => ({ id, label, present: !!control(id), on: !!control(id)?.checked })); }
  function control(id) { return D.querySelector('input[data-layer-id="' + (W.CSS && CSS.escape ? CSS.escape(id) : id) + '"]'); }
  function toggleLayer(id, on) {
    const c = control(id);
    if (!c) return { ok: false, id, reason: 'no layer control for ' + id + ' in this composition' };
    if (on === undefined || !!on !== c.checked) c.click(); // the shell's own handler does the work
    return { ok: true, id, on: c.checked };
  }

  // ---- the one screening card ----
  const el = (tag, text, cls) => { const e = D.createElement(tag); if (text != null) e.textContent = String(text); if (cls) e.className = cls; return e; };
  const km2 = n => finite(n) ? n.toFixed(2) + ' km' : 'not measured';
  function style() {
    if (D.getElementById('pilotnav-screening-style')) return;
    const st = el('style'); st.id = 'pilotnav-screening-style';
    st.textContent = '#pilotnav-screening-card{position:fixed;z-index:1190;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom));max-height:46vh;overflow:auto;'
      + 'background:#0d1720;color:#e9f3f8;border:1px solid #3d5a6e;border-radius:10px;padding:10px 12px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px #0009;overscroll-behavior:contain}'
      + '@media (min-width:760px){#pilotnav-screening-card{left:auto;right:12px;width:380px;bottom:12px;max-height:60vh}}'
      + '#pilotnav-screening-card h3{margin:2px 0 6px;font-size:14px;padding-right:52px;min-height:40px}#pilotnav-screening-card h4{margin:10px 0 4px;font-size:13px;color:#9fd3e8}'
      + '#pilotnav-screening-card .pns-cap{color:#a9bccb;font-size:11.5px;margin:4px 0}#pilotnav-screening-card .pns-state{font-weight:600}'
      + '#pilotnav-screening-card button,#pilotnav-screening-card select{min-height:44px;min-width:44px;font:inherit;color:#e9f3f8;background:#18303f;border:1px solid #567a90;border-radius:6px;margin:3px 4px 3px 0;padding:6px 10px}'
      + '#pilotnav-screening-card .pns-x{position:absolute;top:4px;right:4px}#pilotnav-screening-card ol{margin:4px 0;padding-left:20px}#pilotnav-screening-card a{color:#8fd8ff}';
    D.head.appendChild(st);
  }
  // No two panels overlap (CONTRACT section 7): sit above any fixed bottom control row (the SatNav dock).
  function place(card) {
    let top = innerHeight;
    for (const e of D.body.querySelectorAll('*')) {
      if (e === card || card.contains(e) || e.contains(card)) continue;
      const cs = getComputedStyle(e);
      if (cs.position !== 'fixed' || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const r = e.getBoundingClientRect();
      if (r.height > 0 && r.width > 40 && r.bottom >= innerHeight * 0.9 && r.top > innerHeight * 0.6) top = Math.min(top, r.top);
    }
    // M5 (integration, CONTRACT section 7: no two panels overlap): the open PILOT sheet counts too. Below the card's
    // 760 px breakpoint the card sits above the sheet and never reaches up over the search bar.
    const sheet = D.getElementById('pilotnav-view');
    if (sheet && innerWidth < 760 && !sheet.hidden && getComputedStyle(sheet).display !== 'none') {
      const r = sheet.getBoundingClientRect(); if (r.height > 0) top = Math.min(top, r.top);
    }
    card.style.bottom = Math.max(8, innerHeight - top + 8) + 'px';
    if (innerWidth < 760) card.style.maxHeight = Math.max(120, top - 8 - 170) + 'px';
  }
  function closeCard() { S.serial++; if (S.card) { S.card.remove(); S.card = null; } emit('screening', { open: false }); }
  function emit(name, detail) { try { D.dispatchEvent(new CustomEvent('pilotnav:' + name, { detail })); } catch (_) { /* old engines */ } }
  function section(card, title) { const s = el('section'); s.appendChild(el('h4', title)); card.appendChild(s); return s; }

  async function openCard(lat, lon, { source = 'tap' } = {}) {
    if (!finite(lat) || !finite(lon)) return null;
    const M = await core();
    closeCard(); style();
    const serial = ++S.serial;
    const card = S.card = el('div'); card.id = 'pilotnav-screening-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Screening');
    const x = el('button', '×', 'pns-x'); x.setAttribute('aria-label', 'Close screening'); x.onclick = closeCard; card.appendChild(x);
    card.appendChild(el('h3', 'Screening at ' + lat.toFixed(5) + ', ' + lon.toFixed(5)));
    card.appendChild(el('p', M.CAPTIONS.distance, 'pns-cap'));
    const vic = section(card, 'Nearest grid substation (GridAtlas neon engine)'); vic.appendChild(el('p', 'Measuring…'));
    const lig = section(card, 'Lightning proximity'); lig.appendChild(el('p', 'Reading the lightning layer…'));
    const lay = section(card, 'Layers');
    for (const l of layerIds()) {
      const b = el('button', (l.on ? 'Hide ' : 'Show ') + l.label); b.disabled = !l.present; b.dataset.layer = l.id;
      if (!l.present) b.title = 'Not in this composition';
      b.onclick = () => { toggleLayer(l.id); closeCard(); }; // PLAN 3.4: toggle -> card closes; the camera is not touched
      lay.appendChild(b);
    }
    D.body.appendChild(card); // a sibling of the PILOT sheet, so place() can keep the two apart
    place(card);
    emit('screening', { open: true, lat, lon, source });
    const [v, f] = await Promise.all([vicinity(lat, lon).catch(e => (note(e), null)), lightningNear(lat, lon).catch(e => (note(e), null))]);
    if (serial !== S.serial) return null;
    S.last = { lat, lon, vicinity: v, lightning: f };
    renderVicinity(vic, v, M); renderLightning(lig, f, M);
    return S.last;
  }
  function renderVicinity(s, v, M) {
    s.replaceChildren(s.firstChild);
    if (!v || v.state !== 'READY') { s.appendChild(el('p', M.CAPTIONS.unknownEngine, 'pns-state')); return; }
    const n = v.nearest;
    if (!n) s.appendChild(el('p', 'No qualifying substation in the loaded records. Not evidence that none exists.'));
    else {
      s.appendChild(el('p', (n.name || 'Unnamed substation') + ' · ' + km2(n.km) + ' · ' + (n.kv || []).map(k => k + ' kV').join(', ')
        + ' · bearing ' + Math.round(n.bearingDeg) + '° ' + M.compass16(n.bearingDeg), 'pns-state'));
      if (n.beyond_draw_radius) s.appendChild(el('p', 'Beyond the engine draw radius of ' + n.draw_radius_km + ' km; still the nearest mapped.', 'pns-cap'));
    }
    s.appendChild(el('p', 'Substations at ≥' + v.minimum_kv + ' kV within 2 / 5 / 10 / 25 km: ' + M.BANDS_KM.map(b => v.bands[b]).join(' / ')
      + (v.unclassified === null ? ' · unclassified count unknown' : ' · ' + v.unclassified + ' loaded records without a qualifying voltage or location (not counted, not zero)'), 'pns-cap'));
    s.appendChild(el('p', M.CAPTIONS.bearing, 'pns-cap'));
  }
  function renderLightning(s, f, M) {
    s.replaceChildren(s.firstChild);
    s.appendChild(el('p', M.CAPTIONS.lightning, 'pns-cap'));
    if (!f || f.state === 'UNKNOWN') {
      s.appendChild(el('p', 'UNKNOWN' + (f && f.reason ? ': ' + f.reason : '') + '. Unknown, not zero flashes.', 'pns-state'));
      const on = el('button', 'Turn on the lightning layer');
      on.onclick = () => { try { NS.ukLightning?.setOn?.(true); } catch (e) { note(e); } closeCard(); };
      s.appendChild(on); return;
    }
    s.appendChild(el('p', f.state + ' · ' + f.total_within + ' optical flash(es) within ' + f.within_km + ' km in the loaded ' + (f.window.period || '') + ' window'
      + (f.reason ? ' (' + f.reason + ')' : ''), 'pns-state'));
    s.appendChild(el('p', f.coverage_note, 'pns-cap'));
    if (!f.flashes.length) return;
    const ol = el('ol');
    for (const x of f.flashes.slice(0, 5)) ol.appendChild(el('li', km2(x.km) + ' · ' + (x.time_utc ? x.time_utc.replace('T', ' ').slice(0, 19) + ' UTC' : 'time unknown')));
    s.appendChild(ol);
    const nearest = (NS.ukLightning?.state?.res?.ev || []).find(e => e && String(e.id) === f.flashes[0].id);
    if (!nearest) return;
    const rad = el('select'); rad.setAttribute('aria-label', 'Nearby solar search radius');
    for (const r of M.RADIUS_CHOICES_KM) { const o = el('option', r + ' km'); o.value = r; o.selected = r === S.radiusKm; rad.appendChild(o); }
    const kv = el('select'); kv.setAttribute('aria-label', 'Minimum declared substation voltage');
    for (const k of M.MINIMUM_KV_CHOICES) { const o = el('option', k ? '≥' + k + ' kV' : 'All declared voltage classes'); o.value = k; o.selected = k === S.minimumKv; kv.appendChild(o); }
    const go = el('button', 'Screen nearest flash against the grid');
    const out = el('div');
    go.onclick = async () => {
      S.radiusKm = Number(rad.value); S.minimumKv = Number(kv.value);
      const serial = S.serial; out.replaceChildren(el('p', 'Loading genuine substation and solar source records…'));
      try { const r = await lightningContext(nearest); if (serial === S.serial) renderContext(out, r, M); }
      catch (e) { note(e); if (serial === S.serial) out.replaceChildren(el('p', 'Unable to compute: ' + e.message + '. No result inferred.', 'pns-state')); }
    };
    s.append(rad, kv, go, out);
  }
  function renderContext(out, r, M) {
    const c = r.context;
    out.replaceChildren(el('p', r.state + ' · Ventus Grid Engine ' + M.ENGINE_PIN.split('@')[1].slice(0, 7) + ' · ' + c.status, 'pns-state'));
    if (r.issues.length) out.appendChild(el('p', 'PARTIAL SOURCE FAILURE: ' + r.issues.join('; '), 'pns-cap'));
    const subs = el('ol');
    if (!c.substations.length) out.appendChild(el('p', M.CAPTIONS.substationsNone));
    c.substations.forEach((p, i) => {
      const b = r.bearings[i];
      subs.appendChild(el('li', (p.name || 'Unnamed substation') + ' · ' + km2(p.km) + ' · declared ' + p.voltages_kv.map(k => k + ' kV').join(', ')
        + (b ? ' · ' + Math.round(b.bearing_deg) + '° ' + b.compass : '')));
    });
    out.appendChild(el('h4', 'Six nearest substations at ' + (c.search.minimum_substation_kv ? '≥' + c.search.minimum_substation_kv + ' kV' : 'any declared voltage')));
    out.appendChild(subs);
    out.appendChild(el('h4', 'REPD solar projects within ' + c.search.radius_km + ' km'));
    if (!c.nearby_solar.length) out.appendChild(el('p', M.CAPTIONS.solarNone));
    const sol = el('ol');
    c.nearby_solar.slice(0, 10).forEach((p, i) => {
      const li = el('li', p.name + ' · ' + km2(p.km) + ' · ' + (p.capacity_mw === null ? 'MW not declared' : p.capacity_mw + ' MW as recorded') + ' ');
      // CONTRACT v1.3: the Pipeline News MAP link (buildAtlasV9DeepLink), the same builder Pilot uses; none if it fails closed.
      const href = r.map_links && r.map_links[i];
      if (href) { const a = el('a', 'open in GridAtlas'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.appendChild(a); }
      sol.appendChild(li);
    });
    out.appendChild(sol);
    out.appendChild(el('p', 'Scanned ' + c.search.scanned_geolocated_substations + ' located substations and ' + c.search.scanned_repd_solar_projects + ' located REPD solar projects.', 'pns-cap'));
    for (const t of r.captions) out.appendChild(el('p', t, 'pns-cap'));
  }

  // ---- triggers: fly-to arrival, and a tap on empty map while the combined view is open ----
  function viewOpen() { try { return !!W.__GRIDATLAS_PILOTNAV__?.view?.isOpen?.(); } catch (_) { return false; } }
  D.addEventListener('pilotnav:view', () => { if (S.card) place(S.card); });
  addEventListener('resize', () => { if (S.card) place(S.card); });
  D.addEventListener('pilotnav:arrive', e => { const d = e.detail || {}; if (viewOpen()) openCard(d.lat, d.lon, { source: 'arrive' }).catch(note); });
  D.addEventListener('pilotnav:view', e => { if (e.detail && e.detail.open === false) closeCard(); });
  let tapBound = false;
  function bindTap() {
    const m = map();
    if (!m || tapBound || typeof m.on !== 'function') return !!tapBound;
    tapBound = true;
    m.on('click', e => {
      if (!viewOpen() || NS.ukLightning?.state?.on) return; // the lightning overlay owns taps while it is on
      let hits = [];
      try { hits = m.queryRenderedFeatures(e.point).filter(f => /^src-|neon|ukpn|repd|satnav/i.test(String(f.source || f.layer?.source || ''))); } catch (_) { hits = []; }
      if (hits.length) return; // another module's feature was tapped: its card wins
      openCard(e.lngLat.lat, e.lngLat.lng, { source: 'tap' }).catch(note);
    });
    return true;
  }

  const api = Object.freeze({ lightningNear, vicinity, lightningContext, openCard, closeCard, layerIds, toggleLayer, state: S });
  NS.pilotnavScreening = api;
  function attach() {
    if (S.attached) return true;
    const P = W.__GRIDATLAS_PILOTNAV__;
    if (!P) return false;
    try {
      if (typeof P.extend === 'function') { P.extend('screening', api); S.attached = true; }
      else if (!P.screening && Object.isExtensible(P)) { Object.defineProperty(P, 'screening', { value: api, enumerable: true }); S.attached = true; }
    } catch (e) { note(e); }
    return S.attached;
  }
  let tries = 0;
  (function poll() { const a = attach(), b = bindTap(); if ((!a || !b) && ++tries < 120) setTimeout(poll, 500); })();
  D.addEventListener('pilotnav:ready', attach);
})();
