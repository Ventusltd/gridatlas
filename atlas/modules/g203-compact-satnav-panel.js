/* V9.203: presentation-only SatNav cartridge. Native controls and route state stay owned by their existing modules. */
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
  `;
  document.head.append(style);
}();
