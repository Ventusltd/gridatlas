/* V9.223: visible search results stack above the SatNav panel. V9.203: presentation-only SatNav cartridge. Native controls and route state stay owned by their existing modules. */
void function () {
  if (document.getElementById('g203-satnav-panel-style')) return;
  const style = document.createElement('style');
  style.id = 'g203-satnav-panel-style';
  style.textContent = `
    html #satnav-compact {
      --g203-panel-width: min(208px, calc(100vw - 16px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)));
      --g203-panel-top: max(8px, env(safe-area-inset-top, 0px), var(--gridatlas-menu-bar-clear, 8px), var(--satnav-measured-menu-bottom, 8px));
      --g203-panel-reserve: calc(var(--g203-dock-clearance, 64px) + var(--g203-access-reserve, 48px) + env(safe-area-inset-bottom, 0px));
      left: max(8px, env(safe-area-inset-left, 0px)) !important;
      right: auto !important;
      top: var(--g203-panel-top) !important;
      bottom: auto !important;
      width: var(--g203-panel-width) !important;
      box-sizing: border-box;
      max-height: max(44px, calc(100dvh - var(--g203-panel-top) - var(--g203-panel-reserve))) !important;
      overflow-x: hidden;
      overflow-y: auto;
      gap: 3px;
      font: 12px/1.25 system-ui, sans-serif;
    }
    html:has(#satnav-access[open]:not([hidden])) #satnav-compact {
      --g203-access-reserve: calc(40dvh + 4px);
    }
    html #satnav-compact[hidden] { display: none !important; }
    html #satnav-compact button,
    html #satnav-compact select,
    html #satnav-compact summary {
      box-sizing: border-box;
      min-width: 0;
      max-width: 100%;
      min-height: 44px;
      padding: 4px 5px;
      font: inherit;
      overflow-wrap: anywhere;
    }
    html #satnav-compact summary { cursor: pointer; }
    html #satnav-compact .satnav-row { gap: 3px; }
    html #satnav-compact .satnav-row button { flex: 1 1 0; }
    html #satnav-compact .satnav-endpoint b { width: 38px; }
    html #satnav-compact #satnav-walk-actions { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 3px; }
    html #satnav-compact #satnav-walk-actions select { grid-column: 1 / -1; }
    html #satnav-compact #satnav-field-tools { display: grid; gap: 3px; min-width: 0; }
    html #satnav-compact #satnav-field-tools > * { min-width: 0; max-width: 100%; }
    html #satnav-compact details { background: #081820ed; border-radius: 4px; overflow-wrap: anywhere; }
    html #satnav-compact details summary { padding-inline: 6px; }
    html #satnav-compact input:not([type=file]) { min-width: 0; max-width: 100%; box-sizing: border-box; }
    html #satnav-compact .satnav-readout, html #satnav-compact #satnav-walk-guidance { padding: 3px 5px; font-size: 11px; }
    html #satnav-access {
      left: max(8px, env(safe-area-inset-left, 0px)) !important;
      right: auto !important;
      bottom: calc(var(--g203-dock-clearance, 64px) + env(safe-area-inset-bottom, 0px)) !important;
      width: min(208px, calc(100vw - 16px));
      max-width: calc(100vw - 16px);
      box-sizing: border-box;
      max-height: 40dvh;
      overflow-y: auto;
    }
    html #satnav-access summary { min-height: 44px; display: flex; align-items: center; }
    @media (orientation: landscape) and (max-height: 500px) {
      html #satnav-compact { --g203-panel-width: min(190px, calc(100vw - 16px)); }
    }

    /* ORIENT-16: presentation only; no camera, GPS, or route state changes. */
    @media (orientation: landscape) and (max-height: 500px) and (min-width: 600px) {
      html #satnav-compact { --g203-panel-width: min(172px, calc(100vw - 16px - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px))); }
    }
    @media (min-width: 1600px) and (min-height: 700px) {
      html #satnav-compact { --g203-panel-width: min(288px, calc(100vw - 16px)); font-size: 13px; }
      html #satnav-compact #satnav-walk-guidance { font-size: 13px; }
    }
    html #satnav-walk-actions:has(option[value="walking"]:checked) #satnav-walk-mode {
      border-color: #8bf7f7; animation: orient16-walking 240ms ease-out 1;
    }
    html #satnav-walk-actions:has(option[value="driving"]:checked) #satnav-walk-mode {
      border-color: #ffcf80; animation: orient16-driving 140ms ease-out 1;
    }
    html #satnav-walk-actions:has(option[value="direct"]:checked) #satnav-walk-mode {
      border-color: #b2faf7; animation: orient16-manual 180ms ease-out 1;
    }
    @keyframes orient16-walking { from { box-shadow: inset 0 0 0 2px #8bf7f7; } to { box-shadow: none; } }
    @keyframes orient16-driving { from { box-shadow: inset 0 0 0 2px #ffcf80; } to { box-shadow: none; } }
    @keyframes orient16-manual { from { box-shadow: inset 0 0 0 2px #b2faf7; } to { box-shadow: none; } }
    @media (prefers-reduced-motion: reduce) {
      html #satnav-walk-actions:has(option:checked) #satnav-walk-mode { animation: none !important; }
    }
  `;
  document.head.append(style);
  // V9.223: while address-search results are shown, lift the search bar above the SatNav panel so they can be tapped on a phone.
  // Engine-independent (no :has()): mirror the results element's inline display; bounded retry until the shell control exists.
  let attempts = 0;
  const liftSearch = () => {
    const results = document.getElementById('search-results');
    const wrapper = results?.closest('.search-bar-wrapper');
    if (!results || !wrapper) { if (++attempts <= 40) setTimeout(liftSearch, 250); return; }
    const sync = () => { wrapper.style.zIndex = results.style.display === 'block' ? '10040' : ''; };
    new MutationObserver(sync).observe(results, { attributes: true, attributeFilter: ['style'] });
    sync();
  };
  liftSearch();
}();
