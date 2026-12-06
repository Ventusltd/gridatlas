/* SPDX-License-Identifier: Apache-2.0
   GridAtlas development preview cartridge "drone-view-handoff" (generation 202612061920).
   Development only: not promoted, not accepted. Production atlas/current.json and STATE.md are untouched.

   The way from GridAtlas into Drone View (the 3D survey of a local window, cosmic repository) at the same place.
   No new button on the map. It lives where the reader already is:
     on every map card (a project, a substation, a searched place, an arrival), one control for the card's own point:
       "3D" in the card's own bar when it has one, because on a phone a card arrives minimised to that bar; otherwise
       one line in the card, "Open in Drone View (3D)". The bar's "3D" carries those words as its name;
     in the View menu: one item, "Open this view in Drone View (3D)", for the centre of the map.
   It reads the map and builds one address. It fetches nothing, stores nothing, adds no unload listener (so the
   browser's Back can hand this map back as it was) and changes no other cartridge's bytes.

   The address is the navigate contract's hand-off link, handoffUrl('pilot', { lat, lon, zoom, node })
   (cosmic@1b975ca3 tools/explore/theme/gridnav-core.js:337-347 and :393-397, NAVIGATE-CONTRACT.md sections 4 and 6),
   rebuilt here to the byte from its published form and not copied:
     latitude, longitude  6 decimals, about 0.1 m: the card's own point (the popup's anchor), or the map centre.
     zoom                 this map's zoom, 3 to 18, two decimals. Drone View lands where the same ground fills its screen.
     node                 repd:<reference>, only when this page's own address names that REPD reference and the card
                          prints it or stands on the very point that address gives for it (to 5 decimals, about
                          1 m). No other identity is claimed; unknown is left out, never written as zero.
     source_app           gridatlas.
   Nothing about the reader or the device is in it. The place travels in the query string, as GridAtlas's own deep
   links do, so the host that serves Drone View sees it in the request, as a tile host sees a tile.

   Drone View reads this form from its release that carries pilot-fuse.js on the B04 core (PILOT.fuse); before that
   release it reads latitude and longitude as a route destination, so this preview is for trying after it.
   Both apps draw an illustrative model from public data. Neither is live, and this link claims nothing about the place. */
(function droneViewHandoff() {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const W = window, D = document;
  const NS = (W.__GRIDATLAS_MODULES__ = W.__GRIDATLAS_MODULES__ || {});
  if (NS.droneViewHandoff) return;

  const SCHEMA = 'gridatlas.drone-view-handoff.v1', GENERATION = '202612061920';
  const DRONE_VIEW = 'https://code.globalgrid2050.com/explore-code/pilot/';   // gridnav-core.js:330
  const CARD_LABEL = 'Open in Drone View (3D)', BAR_LABEL = '3D', VIEW_LABEL = 'Open this view in Drone View (3D)';
  const HINT = 'Drone View opens in a hover, looking at this point, where the same ground fills the screen.';
  const NOT_READY = 'The map is not ready yet, so there is no place to open. Try again in a moment.';
  const ITEM_ID = 'gridatlas-drone-view-handoff', BAR_ID = 'gridatlas-menu-bar', MARK = 'data-gm-drone-view';
  const ZOOM_MIN = 3, ZOOM_MAX = 18;                                          // gridnav-core.js:88
  const NODE_ID = /^(sub|ukpn|line|repd|pt):[A-Za-z0-9._\-~,+]{1,160}$/;      // gridnav-core.js:188
  const REPD_REF = /^[A-Za-z0-9-]{1,40}$/;                                    // this repository's own test of a REPD reference
  const MAX_TRIES = 240;                                                      // 60 s: the menu bar installs only after the layer controls exist

  const finite = value => typeof value === 'number' && Number.isFinite(value);
  // Number(null) is 0, not NaN: a missing value must stay missing, never become zero
  const number = value => (value === null || value === undefined || value === '' ? NaN : Number(value));
  const usablePlace = (lat, lon) => finite(lat) && finite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180
    && !(Math.abs(lat) < 1e-6 && Math.abs(lon) < 1e-6);
  const wrapLongitude = lon => (finite(lon) && Math.abs(lon) > 180 ? ((lon + 540) % 360 + 360) % 360 - 180 : lon);
  const round = (value, places) => { const k = Math.pow(10, places); return Math.round(value * k) / k; };

  /* ------------------------------------------------------------ the address */
  // view: { lat, lon, zoom, node }; everything but lat and lon may be missing. Returns '' when there is no place.
  function droneViewUrl(view) {
    if (!view) return '';
    const lat = number(view.lat), lon = wrapLongitude(number(view.lon));
    if (!usablePlace(lat, lon)) return '';
    const parts = [], put = (key, value) => parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
    put('latitude', round(lat, 6));
    put('longitude', round(lon, 6));
    const zoom = number(view.zoom);
    if (finite(zoom)) put('zoom', round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)), 2));
    if (typeof view.node === 'string' && NODE_ID.test(view.node)) put('node', view.node);
    put('source_app', 'gridatlas');
    return DRONE_VIEW + '?' + parts.join('&');
  }
  const theMap = () => { const map = W.__GRIDATLAS_V9_MAP__; return map && typeof map.getCenter === 'function' ? map : null; };
  function mapZoom() {
    const map = theMap();
    try { const zoom = map && typeof map.getZoom === 'function' ? number(map.getZoom()) : NaN; return finite(zoom) ? zoom : null; }
    catch (error) { return null; }
  }
  function mapView() {
    const map = theMap();
    if (!map) return null;
    try { const centre = map.getCenter() || {}; return { lat: number(centre.lat), lon: number(centre.lng), zoom: mapZoom() }; }
    catch (error) { return null; }
  }
  // The REPD reference this page's own address names, as a contract node id: when the card prints that reference too,
  // or stands on the very point the address gives for it. Any other card on the page claims nothing.
  function repdNode(content, at) {
    let query = null, ref = '';
    try { query = new URLSearchParams(W.location.search); ref = String(query.get('repd_ref') || '').trim(); } catch (error) { return null; }
    if (!REPD_REF.test(ref) || !content) return null;
    if (new RegExp('(^|[^A-Za-z0-9-])REPD\\s+' + ref + '($|[^A-Za-z0-9-])').test(String(content.textContent || ''))) return 'repd:' + ref;
    const lat = number(query.get('latitude')), lon = number(query.get('longitude'));
    const same = at && usablePlace(lat, lon) && round(number(at.lat), 5) === round(lat, 5) && round(number(at.lng), 5) === round(lon, 5);
    return same ? 'repd:' + ref : null;
  }
  function cardView(popup, content) {
    try {
      const at = popup && typeof popup.getLngLat === 'function' ? popup.getLngLat() : null;
      if (!at) return null;
      return { lat: number(at.lat), lon: number(at.lng), zoom: mapZoom(), node: repdNode(content, at) };
    } catch (error) { return null; }
  }

  /* ------------------------------------------------------------ a link that names the place as it is when used */
  const state = { schema: SCHEMA, generation: GENERATION, view_menu: 'WAITING_FOR_VIEW_MENU', cards: 'WAITING_FOR_MAP_LIBRARY',
    tries: 0, cards_dressed: 0, url: null, errors: [] };
  const note = error => { state.errors.push(String(error && error.message || error).slice(0, 160)); if (state.errors.length > 10) state.errors.shift(); };
  // Same tab, so the browser's Back returns to this map.
  function arm(link, view) {
    const refresh = () => {
      const url = droneViewUrl(view());
      state.url = url || null;
      if (url) { link.setAttribute('href', url); link.removeAttribute('aria-disabled'); link.setAttribute('title', HINT); }
      else { link.removeAttribute('href'); link.setAttribute('aria-disabled', 'true'); link.setAttribute('title', NOT_READY); }
      return url;
    };
    ['pointerdown', 'touchstart', 'mouseenter', 'focus', 'keydown', 'contextmenu', 'click'].forEach(type => link.addEventListener(type, refresh));
    refresh();
    return refresh;
  }

  /* ------------------------------------------------------------ on every map card */
  const CARD_STYLE = 'display:block;min-height:44px;line-height:44px;margin:6px 0 0;padding:0 2px;border-top:1px solid #19343b;'
    + 'color:#8de5dc;font:12px/44px ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.03em;text-decoration:none;'
    + 'white-space:nowrap;cursor:pointer;touch-action:manipulation';
  // in the card's bar: the size and the look of the bar's own two controls
  const BAR_STYLE = 'display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;min-width:44px;height:44px;'
    + 'box-sizing:border-box;padding:0 8px;border:1px solid #2f6f75;border-radius:3px;background:#050a0d;color:#8de5dc;'
    + 'font:bold 13px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em;text-decoration:none;cursor:pointer;'
    + 'touch-action:manipulation';
  const watched = typeof WeakSet === 'function' ? new WeakSet() : null;
  // The bar a cartridge gives a card (grip, title, minimise, close). On a phone the card arrives minimised to it.
  function cardBar(content) {
    const bar = content.querySelector('.gridatlas-card-bar');
    return bar && bar.parentNode === content ? bar : null;
  }
  function makeLink(popup, content, inBar) {
    const link = D.createElement('a');
    link.setAttribute(MARK, 'card');
    if (inBar) { link.setAttribute('role', 'button'); link.setAttribute('aria-label', CARD_LABEL); }
    link.setAttribute('style', inBar ? BAR_STYLE : CARD_STYLE);
    link.textContent = inBar ? BAR_LABEL : CARD_LABEL;
    // a tap on the link is not a tap on the map under the card, and not the start of a drag of the card
    ['click', 'pointerdown', 'mousedown', 'touchstart', 'dblclick'].forEach(type => link.addEventListener(type, event => event.stopPropagation()));
    arm(link, () => cardView(popup, content));
    return link;
  }
  // One control a card: in its bar when it has one, else one line at the end of what the card holds. A card that is
  // written again (setHTML), or given its bar later, is put right once; nothing is moved twice, so no observer loop.
  function dress(popup) {
    const box = popup && typeof popup.getElement === 'function' ? popup.getElement() : null;
    const content = box && box.querySelector ? box.querySelector('.maplibregl-popup-content') : null;
    if (!content) return false;
    const bar = cardBar(content), marks = content.querySelectorAll('[' + MARK + '="card"]');
    let inBar = null, inBody = null;
    for (let i = 0; i < marks.length; i += 1) { if (bar && marks[i].parentNode === bar) inBar = marks[i]; else inBody = marks[i]; }
    let changed = false;
    if (bar) {
      if (!inBar) { bar.insertBefore(makeLink(popup, content, true), bar.querySelector('.min')); changed = true; }
      if (inBody && inBody.parentNode) inBody.parentNode.removeChild(inBody);   // the bar's control stands for it
    } else if (!inBody) { content.appendChild(makeLink(popup, content, false)); changed = true; }
    if (changed) state.cards_dressed += 1;
    if (watched && !watched.has(content) && typeof MutationObserver === 'function') {
      watched.add(content);
      new MutationObserver(() => { try { if (content.isConnected !== false) dress(popup); } catch (error) { note(error); } })
        .observe(content, { childList: true });
    }
    return changed;
  }
  function watchCards() {
    const Popup = W.maplibregl && W.maplibregl.Popup;
    if (!Popup || !Popup.prototype || typeof Popup.prototype.addTo !== 'function') return false;
    if (Popup.prototype.__gridatlasDroneView) return true;
    const addTo = Popup.prototype.addTo;
    Popup.prototype.addTo = function addToWithDroneView() {
      const result = addTo.apply(this, arguments);
      try { dress(this); } catch (error) { note(error); }   // the card itself must never fail because of this line
      return result;
    };
    Popup.prototype.__gridatlasDroneView = GENERATION;
    state.cards = 'WATCHING';
    return true;
  }

  /* ------------------------------------------------------------ in the View menu that is already there */
  let item = null;
  function viewMenu() {
    const bar = D.getElementById(BAR_ID);
    if (!bar) return null;
    const titles = Array.prototype.slice.call(bar.querySelectorAll('.gm-title'));
    const title = titles.find(node => String(node.textContent || '').trim().toLowerCase() === 'view');
    const panel = title ? D.getElementById(title.getAttribute('aria-controls') || '') : null;
    return title && panel ? { title, panel } : null;
  }
  function mountItem() {
    if (item && item.parentNode) return true;
    if (D.getElementById(ITEM_ID)) return true;          // another copy of this cartridge got there first
    const menu = viewMenu();
    if (!menu) return false;
    item = D.createElement('a');
    item.id = ITEM_ID;
    item.setAttribute('role', 'button');                 // the menu styles [role="button"] as a 44 px row
    item.setAttribute(MARK, 'view');
    item.setAttribute('style', 'text-decoration:none');
    item.textContent = VIEW_LABEL;
    const refresh = arm(item, mapView);
    menu.title.addEventListener('click', refresh);       // and when the menu opens
    menu.panel.appendChild(item);                        // once; never re-appended, so no observer loop
    state.view_menu = 'MOUNTED';
    return true;
  }

  NS.droneViewHandoff = Object.freeze({
    schema: SCHEMA, generation: GENERATION, drone_view: DRONE_VIEW, labels: Object.freeze({ card: CARD_LABEL, bar: BAR_LABEL, view: VIEW_LABEL }),
    droneViewUrl, mapView, state: () => ({ ...state, errors: state.errors.slice() })
  });

  let cardsOn = false, itemOn = false;
  const attempt = () => {
    try { cardsOn = cardsOn || watchCards(); itemOn = itemOn || mountItem(); } catch (error) { note(error); }
    return cardsOn && itemOn;
  };
  if (!attempt()) {
    const timer = W.setInterval(() => {
      state.tries += 1;
      if (attempt() || state.tries >= MAX_TRIES) {
        W.clearInterval(timer);
        if (!cardsOn) state.cards = 'NO_MAP_LIBRARY';
        if (!itemOn) state.view_menu = 'NO_VIEW_MENU';
      }
    }, 250);
  }
})();
