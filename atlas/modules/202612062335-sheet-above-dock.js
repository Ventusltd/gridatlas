/* SPDX-License-Identifier: Apache-2.0
   GridAtlas development preview cartridge "sheet-above-dock" (generation 202612062335).
   Development only: not promoted, not accepted.

   On a phone a map card docks to the bottom edge as a sheet (html.gridatlas-sheet-open,
   .maplibregl-popup.gridatlas-sheet) and arrives minimised to its bar. V9.216's compact dock
   (#g203-native-dock: SATNAV / GRID / SUBS / LAYERS, fixed at the bottom left, z-index 10031) is
   drawn over that bar, so the bar's own controls under it (the Drone View "3D", the minimise) are on
   screen but cannot be tapped. Measured at 390x844: bar 781-835, dock 772-836.

   This reserves the dock's height as a bottom inset for the sheet: while the dock is shown, the sheet
   sits on top of it instead of under it. The dock is not moved, hidden or shrunk, and nothing else
   changes: no request, no storage, no listener on the map. Without a dock (desktop, V9.197) it does
   nothing. The expanded sheet keeps its own height, capped so it never runs above the screen. */
(() => {
  'use strict';
  const W = window, D = document, ROOT = D.documentElement;
  const NS = (W.__GRIDATLAS_MODULES__ = W.__GRIDATLAS_MODULES__ || {});
  if (NS.sheetAboveDock) return;
  const GAP = 6, CLASS = 'ga-sheet-above-dock', VAR = '--ga-dock-inset';
  const state = { schema: 'gridatlas.sheet-above-dock.v1', generation: '202612062335', dock: 'WAITING', inset: 0, updates: 0 };
  NS.sheetAboveDock = state;

  const style = D.createElement('style');
  style.id = 'ga-sheet-above-dock-style';
  style.textContent =
    'html.gridatlas-sheet-open.' + CLASS + ' .maplibregl-popup.gridatlas-sheet{bottom:var(' + VAR + ',0px) !important}' +
    'html.gridatlas-sheet-open.' + CLASS + ' .maplibregl-popup.gridatlas-sheet .maplibregl-popup-content{' +
    'max-height:min(var(--gridatlas-sheet-h,56dvh),calc(100dvh - var(' + VAR + ',0px) - 56px)) !important}';
  (D.head || ROOT).appendChild(style);

  /* The inset is the distance from the dock's top edge to the bottom of the screen, plus a gap. */
  function insetFor(rect, viewportHeight) {
    if (!rect || rect.height <= 0 || rect.width <= 0) return 0;
    if (rect.bottom < viewportHeight - 2 * 44 - 32) return 0; // not docked at the bottom: nothing to clear
    return Math.max(0, Math.ceil(viewportHeight - rect.top + GAP));
  }
  state.insetFor = insetFor;

  let dock = null, frame = 0;
  function update() {
    frame = 0;
    if (!dock || !dock.isConnected) dock = D.getElementById('g203-native-dock');
    const shown = dock && W.getComputedStyle(dock).display !== 'none' && W.getComputedStyle(dock).visibility !== 'hidden';
    const vh = (W.visualViewport && W.visualViewport.height) || W.innerHeight || 0;
    const inset = shown ? insetFor(dock.getBoundingClientRect(), vh) : 0;
    state.dock = dock ? (shown ? 'SHOWN' : 'HIDDEN') : 'WAITING';
    state.updates += 1;
    if (inset === state.inset && ROOT.classList.contains(CLASS) === inset > 0) return;
    state.inset = inset;
    if (inset > 0) { ROOT.style.setProperty(VAR, inset + 'px'); ROOT.classList.add(CLASS); }
    else { ROOT.classList.remove(CLASS); ROOT.style.removeProperty(VAR); }
  }
  function schedule() { if (!frame) frame = W.requestAnimationFrame(update); }

  W.addEventListener('resize', schedule, { passive: true });
  W.addEventListener('orientationchange', schedule, { passive: true });
  if (W.visualViewport) W.visualViewport.addEventListener('resize', schedule, { passive: true });
  /* The dock mounts after this script and its size follows the tray: watch the dock once it exists,
     and the sheet class on <html>, so the inset is current whenever a card docks. */
  let resize = null;
  const watchDock = () => {
    const found = D.getElementById('g203-native-dock');
    if (found && W.ResizeObserver && !resize) { resize = new W.ResizeObserver(schedule); resize.observe(found); }
    return Boolean(found);
  };
  new W.MutationObserver(schedule).observe(ROOT, { attributes: true, attributeFilter: ['class'] });
  let tries = 0;
  const poll = W.setInterval(() => { tries += 1; schedule(); if (watchDock() || tries > 120) W.clearInterval(poll); }, 500);
  schedule();
})();
