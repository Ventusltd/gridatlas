/* SPDX-License-Identifier: Apache-2.0
   PILOTNAV V9.224 cartridge "pilotnav-substations" (HOMING-46, M2). Development only; production untouched.
   Find substations by postcode, town or substation name, then navigate to one with SatNav or fly there with Pilot.
   - Postcode / town: GridAtlas's own search box and gazetteer, unchanged (gridatlas@08f11b2
     atlas/modules/unified-native-gazetteer.js: postcodes.io, then Nominatim on Enter). Choosing a location result there
     opens "Nearest substations" here, measured from window.__GRIDATLAS_PLACE_SEARCH__.last_location_selection.
   - Substation by name: a "Substations" lane appended to the same search results, from the same substation file the
     neon engine measures (data/grid_substations.geojson).
   - Distances: the neon engine's measure.nearestSubstations (bit for bit). Bearing: SatNav's pinned geodesy
     (satnavSurvey.maths.initialBearingDeg). Logic in tools/pilotnav/substation-finder.mjs.
   - Navigate: tools/pilotnav/nav-bridge.mjs -> satnavSurvey.transferSearchDestination: ONE SatNav destination, owned by
     satnav-waypoint-map. Guidance on or off road as SatNav's mode allows; straight-line legs are labelled by SatNav.
   - Fly there: window.__GRIDATLAS_PILOTNAV__.flight.flyTo, which takes the ONE camera lease (CONTRACT section 3).
   - Unknown, never zero: no voltage -> "unknown"; no engine or data -> "not measured"; a geocoder failure that the
     gazetteer shows as "no match" gets an explicit failure message underneath.
   No camera write, no GPS watch, no layer toggle and no new global here. Test surface: the sheet element's frozen
   `pilotnavSubstations` property (the satnavSurvey pattern). */
(() => {
  'use strict';
  const D = document, W = window;
  if (D.getElementById('pilotnav-substations')) return;
  const root = new URL('../../../', location.href);
  const survey = () => D.querySelector('#satnav-compact')?.satnavSurvey || null;
  const pilot = () => W.__GRIDATLAS_PILOTNAV__ || null;
  const NARROW = () => innerWidth < 700;
  let F = null, B = null, list = null, listPromise = null, sheet = null, mounted = false;
  let query = { text: '', since: 0 };
  const status = { last: null, loads: 0, failures: [] };

  const css = D.createElement('style');
  css.id = 'pilotnav-substations-style';
  css.textContent = `
  #pilotnav-substations{border-radius:6px;background:#081820ed;color:#e4f7f7}
  #pilotnav-substations summary{padding:10px;cursor:pointer;min-height:44px;box-sizing:border-box}
  #pilotnav-substations .pns-body{max-height:min(46dvh,24rem);overflow-y:auto;overscroll-behavior:contain;padding:0 6px 6px}
  #pilotnav-substations p{margin:4px 0;font-size:12px}
  #pilotnav-substations p:empty{display:none}
  #pilotnav-substations .pns-cap{font-size:11px;color:#9cc}
  #pilotnav-substations ol{list-style:none;margin:0;padding:0;display:grid;gap:4px}
  #pilotnav-substations li{border:1px solid #2a5058;border-radius:6px;padding:4px}
  #pilotnav-substations .pns-row{display:flex;gap:4px;margin-top:4px}
  #pilotnav-substations .pns-row button,.pns-lane button{flex:1;min-height:44px;background:#0c2630;color:#e4f7f7;border:1px solid #367078;border-radius:6px;font:inherit;cursor:pointer;touch-action:manipulation}
  #pilotnav-substations .pns-tie{color:#ffd27a}
  .pns-lane{padding:4px 6px;border-top:1px solid #234}
  .pns-lane .pns-row{display:flex;gap:4px;margin-top:4px}
  `;
  D.head.append(css);

  const el = (tag, text, cls) => { const e = D.createElement(tag); if (text != null) e.textContent = String(text); if (cls) e.className = cls; return e; };
  const kmText = km => (typeof km === 'number' && Number.isFinite(km) ? (km < 10 ? km.toFixed(2) : km.toFixed(1)) + ' km' : 'not measured');

  async function modules() {
    if (!F) [F, B] = await Promise.all([import(new URL('tools/pilotnav/substation-finder.mjs', root)), import(new URL('tools/pilotnav/nav-bridge.mjs', root))]);
    return F;
  }
  function measure() { return W.__GRIDATLAS_NEON_LINKS__?.measure || null; }

  // The same file the engine reads (SUBS_URL, secondary-neon-engine.js:1940), through the same fetch path, once.
  function substations() {
    if (list) return Promise.resolve(list);
    if (listPromise) return listPromise;
    listPromise = (async () => {
      await modules();
      const m = measure();
      if (!m) throw new Error('the GridAtlas engine is not loaded');
      status.loads++;
      const response = await fetch(new URL('data/grid_substations.geojson', D.baseURI), { cache: 'force-cache' });
      if (!response.ok) throw new Error('substation data HTTP ' + response.status);
      const data = await response.json();
      const built = F.buildSubstationList(data?.features, m);
      if (!built.length) throw new Error('substation data is empty');
      list = built;
      return list;
    })().catch(error => {
      listPromise = null;
      status.failures.push(String(error?.message || error));
      // Fall back to the engine's own loaded list when it exists (33 kV and above only).
      const own = W.__GRIDATLAS_NEON_LINKS__?.substations;
      if (Array.isArray(own) && own.length) return own;
      throw error;
    });
    return listPromise;
  }

  function mount() {
    if (mounted) return true;
    const host = D.querySelector('#satnav-field-tools');
    if (!host || !survey()) return false;
    mounted = true;
    sheet = D.createElement('details');
    sheet.id = 'pilotnav-substations';
    sheet.innerHTML = '<summary>Nearest substations</summary><div class="pns-body"><p data-pns-title>Search a postcode or town in GridAtlas search, then choose the location. Or type a substation name.</p><p data-pns-msg role="status"></p><ol data-pns-list></ol><p class="pns-cap" data-pns-cap></p></div>';
    host.prepend(sheet);
    sheet.pilotnavSubstations = Object.freeze({ showNearest, showNamed, state: () => ({ ...status, loaded: list ? list.length : 0, query: { ...query } }) });
    return true;
  }

  function openSheet() {
    const s = survey();
    if (!mount()) return false;
    sheet.open = true;
    if (s && !s.isPanelOpen()) s.setPanelOpen(true);
    const view = pilot()?.view;
    if (NARROW() && view?.isOpen?.()) view.close(); // phone: never two sheets at once (CONTRACT section 7)
    return true;
  }

  function say(text) { if (sheet) sheet.querySelector('[data-pns-msg]').textContent = text || ''; }

  function navigate(row) {
    const s = survey();
    const r = B.navigateTo(s, { lat: row.at[1], lon: row.at[0], label: row.name }, { view: pilot()?.view || null, narrow: NARROW() });
    if (!r.ok) { say('SatNav did not take this destination: ' + r.reason); return r; }
    // Start guidance if SatNav offers it now (GPS on); otherwise say what is needed. SatNav's own control does the work.
    // SatNav's Start turns on its own GPS watch when needed (kuiper-r03-walk.js:305-314); this tap is the user's request.
    const start = D.getElementById('satnav-walk-start'), stop = D.getElementById('satnav-walk-stop');
    if (start && !start.hidden && !start.disabled) start.click();
    const started = Boolean(stop && !stop.hidden);
    const needs = 'Guidance needs your location: allow location, then tap Start in SatNav. ';
    say((started ? 'Navigating to ' : 'Destination set: ') + row.name + '. ' + (started ? '' : needs) + F.CAPTIONS.navigate);
    if (started) {
      // GPS can still be refused after the tap; then say so instead of leaving "Navigating" on screen.
      const panel = D.getElementById('satnav-compact');
      const onStop = () => { if (status.last?.name === row.name) { status.last = { ...status.last, started: false }; say('Location unavailable, so guidance stopped. Destination kept: ' + row.name + '. ' + needs + F.CAPTIONS.navigate); } };
      panel?.addEventListener('satnav:stop', onStop, { once: true });
      setTimeout(() => panel?.removeEventListener('satnav:stop', onStop), 15000);
    }
    status.last = { action: 'navigate', name: row.name, at: row.at, started };
    return r;
  }

  function fly(row) {
    const flight = pilot()?.flight;
    if (!flight) { say('Pilot flight is not loaded in this view.'); return Promise.resolve({ ok: false }); }
    say('Flying to ' + row.name);
    status.last = { action: 'fly', name: row.name, at: row.at };
    return flight.flyTo(row.at[1], row.at[0], { source: 'pilotnav-substations', id: row.name, fast: 'auto' })
      .then(() => { say('Over ' + row.name + '. Navigate starts SatNav guidance to it.'); return { ok: true }; },
        reason => { say(reason === 'cancelled' ? 'Flight stopped' : 'Flight unavailable: ' + String(reason?.message || reason)); return { ok: false, reason: String(reason) }; });
  }

  function actions(row) {
    const box = el('div', null, 'pns-row');
    const go = el('button', 'Navigate'); go.type = 'button'; go.dataset.pnsAction = 'navigate';
    const up = el('button', 'Fly there'); up.type = 'button'; up.dataset.pnsAction = 'fly';
    go.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); navigate(row); });
    up.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); void fly(row); });
    box.append(go, up);
    return box;
  }

  function renderRows(rows, titleText, captions) {
    const ol = sheet.querySelector('[data-pns-list]');
    ol.replaceChildren();
    sheet.querySelector('[data-pns-title]').textContent = titleText;
    for (const row of rows) {
      const li = el('li');
      li.dataset.pnsName = row.name;
      const line = el('p');
      const b = el('b', row.name);
      line.append(b, ' · ' + row.kvText + ' · ' + kmText(row.km) + (row.compass ? ' ' + row.compass + ' (' + Math.round(row.bearingDeg) + '°)' : ''));
      if (row.tie) line.append(' ', el('span', 'same distance', 'pns-tie'));
      li.append(line);
      if (row.operator) li.append(el('p', row.operator, 'pns-cap'));
      li.append(actions(row));
      ol.append(li);
    }
    sheet.querySelector('[data-pns-cap]').textContent = captions.join(' ');
  }

  // A postcode / town / place chosen in GridAtlas search -> the engine's nearest substations from that point.
  async function showNearest(lat, lon, label, kind = '') {
    if (!openSheet()) return { state: 'UNKNOWN', message: 'SatNav panel not ready' };
    say('Measuring nearest substations…');
    await modules();
    let d;
    try {
      const subs = await substations();
      d = F.describeNearest(measure(), subs, lat, lon, survey()?.maths?.initialBearingDeg);
    } catch (error) {
      d = { state: 'UNKNOWN', rows: [], beyond: null, message: 'Substation distances not measured: ' + String(error?.message || error) + '.' };
    }
    const rows = d.rows.length ? d.rows : d.beyond ? [d.beyond] : [];
    const caps = [F.CAPTIONS.distance, F.CAPTIONS.substation, F.CAPTIONS.scope, F.CAPTIONS.origin];
    if (kind === 'postcode' || kind === 'postcode_district') caps.push(F.CAPTIONS.postcode);
    renderRows(rows, 'Nearest substations to ' + label, d.state === 'READY' ? caps : []);
    say(d.message);
    status.last = { action: 'nearest', label, lat, lon, state: d.state, rows: rows.map(r => ({ name: r.name, kvText: r.kvText, km: r.km, bearingDeg: r.bearingDeg, tie: r.tie })) };
    return status.last;
  }

  // Substations whose name matches; nearer to the map centre first within a rank.
  async function showNamed(text) {
    await modules();
    const subs = await substations();
    const c = W.__GRIDATLAS_V9_MAP__?.getCenter?.();
    return F.searchByName(subs, text, { near: c ? [c.lng, c.lat] : null, measure: measure() });
  }

  // ---- hooks on GridAtlas search (document capture: the gazetteer stops propagation on its own elements) ----
  const place = () => W.__GRIDATLAS_PLACE_SEARCH__ || null;
  function noteQuery() {
    const input = D.getElementById('search-input');
    query = { text: String(input?.value || '').trim(), since: place()?.geocoder_failures?.length || 0, laneFor: null };
  }
  D.addEventListener('keydown', event => { if (event.target?.id === 'search-input' && event.key === 'Enter') noteQuery(); }, true);
  D.addEventListener('input', event => { if (event.target?.id === 'search-input') noteQuery(); }, true);
  D.addEventListener('click', event => {
    if (event.target?.closest?.('#search-btn')) { noteQuery(); return; }
    const item = event.target?.closest?.('#search-results .search-result-item[data-location-kind]');
    if (!item || event.target.closest('button')) return;
    // The gazetteer's own handler runs next (selectLocation); read its public record afterwards.
    const before = place()?.last_location_selection || null;
    setTimeout(() => {
      const sel = place()?.last_location_selection;
      if (!sel || sel === before || !Number.isFinite(sel.latitude) || !Number.isFinite(sel.longitude)) return;
      void showNearest(sel.latitude, sel.longitude, sel.label + (sel.sublabel ? ' (' + sel.sublabel + ')' : ''), sel.kind);
    }, 0);
  }, true);

  let pending = false;
  function onResults() {
    if (pending) return;
    pending = true;
    queueMicrotask(async () => {
      pending = false;
      const res = D.getElementById('search-results');
      if (!res || res.style.display === 'none' || !query.text) return;
      if (/^Searching/.test(res.textContent.trim())) return;
      if (res.querySelector('[data-pns]')) return; // already annotated for this render
      const marker = el('div'); marker.dataset.pns = 'mark'; marker.hidden = true; res.append(marker);
      const text = query.text;
      await modules();
      const anyResults = Boolean(res.querySelector('.search-result-item'));
      const note = F.searchFailureNote(place()?.geocoder_failures, query.since, text, { anyResults });
      if (note && res.contains(marker)) {
        const n = el('div', note, 'search-no-results'); n.dataset.pns = 'failure'; n.setAttribute('role', 'status');
        res.append(n);
      }
      // The gazetteer's "no match" line is replaced by its lane warning when another lane fails; say the place result.
      if (!note && !anyResults && res.contains(marker) && !/match/i.test(res.textContent) && place()?.last_query !== undefined) {
        const n = el('div', 'No town, place or postcode called "' + text + '" was found.', 'search-no-results'); n.dataset.pns = 'none'; n.setAttribute('role', 'status');
        res.append(n);
      }
      if (text.length < 3) return;
      let named = [];
      try { named = await showNamed(text); }
      catch (error) {
        if (res.contains(marker)) { const n = el('div', 'Substation names not searched: ' + String(error?.message || error), 'search-no-results'); n.dataset.pns = 'names-failed'; res.append(n); }
        return;
      }
      if (!named.length || !res.contains(marker) || query.text !== text) return;
      const lane = el('div', null, 'pns-lane'); lane.dataset.pns = 'names';
      lane.append(el('div', 'Substations named "' + text + '"', 'search-no-results'));
      for (const row of named) {
        const item = el('div', null, 'search-result-item');
        item.dataset.pnsSubstation = row.name;
        item.append(el('b', row.name), el('br'), el('span', row.kvText + (row.operator ? ' · ' + row.operator : '') + (row.km !== null ? ' · ' + kmText(row.km) + ' from the map centre' : '')));
        item.append(actions({ ...row, bearingDeg: null, compass: '', tie: false }));
        lane.append(item);
      }
      res.append(lane);
    });
  }

  function hookResults() {
    const res = D.getElementById('search-results');
    if (!res || res.dataset.pnsHooked) return Boolean(res);
    res.dataset.pnsHooked = '1';
    new MutationObserver(onResults).observe(res, { childList: true });
    return true;
  }

  function start() { mount(); hookResults(); }
  D.addEventListener('satnav:ready', start, { once: true });
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  // The search box and SatNav panel mount asynchronously; retry briefly, then stop (no permanent timer).
  let tries = 0;
  const retry = setInterval(() => { start(); if ((mounted && D.getElementById('search-results')?.dataset.pnsHooked) || ++tries > 120) clearInterval(retry); }, 500);
})();
