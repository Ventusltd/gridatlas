/* UKPN secondary substations: independent, opt-in, verified snapshot only. */
(() => {
  'use strict';
  const W = window, D = document;
  const NS = W.__GRIDATLAS_MODULES__ ||= {};
  if (NS.ukpnSecondary) return;
  const ID = 'gridatlas-ukpn-secondary', LAYER = ID + '-points';
  const MAX = 150000, LIMIT = 30000000, MIN_ZOOM = 14;
  const state = { enabled: false, busy: false, status: 'Off', count: 0 };
  let data = null, revision = 0, map = null, pending = null;
  const controls = [];
  function validate(fc, expected) {
    if (fc?.type !== 'FeatureCollection' || !Array.isArray(fc.features) ||
        fc.features.length !== expected || expected < 1 || expected > MAX)
      throw Error('Invalid secondary site count');
    const ids = new Set();
    for (const f of fc.features) {
      const p = f.properties, c = f.geometry?.coordinates;
      if (f.type !== 'Feature' || f.geometry?.type !== 'Point' ||
          !Array.isArray(c) || c.length !== 2 || !c.every(Number.isFinite) ||
          c[0] < -11 || c[0] > 3 || c[1] < 49.5 || c[1] > 61.5 ||
          typeof p?.site_id !== 'string' || !p.site_id.trim() || ids.has(p.site_id) ||
          p.source !== 'UKPN secondary sites' || p.asset_class !== 'secondary_substation')
        throw Error('Invalid or duplicate secondary site');
      ids.add(p.site_id);
    }
    return fc;
  }
  function renderStatus(status) {
    state.status = status;
    for (const c of controls) {
      c.box.checked = state.enabled;
      c.status.textContent = status;
    }
  }
  function remove() {
    if (!map) return;
    if (map.getLayer(LAYER)) map.removeLayer(LAYER);
    if (map.getSource(ID)) map.removeSource(ID);
  }
  function draw() {
    if (!state.enabled || !data || !map || !map.isStyleLoaded()) return;
    if (!map.getSource(ID)) map.addSource(ID, { type: 'geojson', data });
    if (!map.getLayer(LAYER)) map.addLayer({
      id: LAYER, type: 'circle', source: ID, minzoom: MIN_ZOOM,
      paint: {'circle-color':'#35e6bb','circle-radius':['interpolate',['linear'],['zoom'],14,3,18,8],
        'circle-stroke-color':'#142b32','circle-stroke-width':1}
    });
  }
  async function load() {
    const prefix = W.location.pathname.split('/atlas/')[0];
    const url = new URL(prefix + '/data/ukpn-secondary-sites.manifest.json', W.location.origin);
    const opts = {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(20000)};
    const response = await fetch(url, opts);
    if (!response.ok) throw Error('Authorised UKPN snapshot not installed');
    const manifest = await response.json();
    if (manifest.schema !== 'gridatlas.ukpn-secondary-sites.v1' ||
        manifest.source !== 'UKPN secondary sites' || manifest.licence !== 'CC BY 4.0' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(manifest.snapshot_date) ||
        !/^[a-f0-9]{64}$/.test(manifest.sha256) ||
        !Number.isInteger(manifest.bytes) || manifest.bytes < 1 || manifest.bytes > LIMIT ||
        !Number.isInteger(manifest.count) || manifest.count < 1 || manifest.count > MAX)
      throw Error('Invalid snapshot manifest');
    const raw = await fetch(new URL('ukpn-secondary-sites.geojson', url), opts);
    if (!raw.ok) throw Error('Snapshot unavailable');
    const bytes = await raw.arrayBuffer();
    if (bytes.byteLength !== manifest.bytes) throw Error('Snapshot size mismatch');
    const hash = [...new Uint8Array(await W.crypto.subtle.digest('SHA-256',bytes))]
      .map(n => n.toString(16).padStart(2,'0')).join('');
    if (hash !== manifest.sha256) throw Error('Snapshot hash mismatch');
    return validate(JSON.parse(new TextDecoder().decode(bytes)), manifest.count);
  }
  async function setOn(on) {
    const token = ++revision;
    state.enabled = Boolean(on);
    if (!on) { state.busy = false; remove(); renderStatus('Off'); return; }
    renderStatus('Loading verified UKPN snapshot...');
    state.busy = true;
    try {
      if (!data) {
        if (!pending) pending = load().finally(() => {pending = null;});
        const result = await pending;
        if (token !== revision) return;
        data = result;
      }
      if (token !== revision) return;
      draw();
      state.count = data.features.length;
      renderStatus(state.count.toLocaleString('en-GB') + ' sites; zoom 14+; location only');
    } catch (error) {
      if (token !== revision) return;
      state.enabled = false; remove();
      renderStatus('Unavailable: ' + String(error.message || error));
    } finally { if (token === revision) state.busy = false; }
  }
  function addControl(host) {
    if (!host || host.querySelector('[data-ukpn-secondary-control]')) return;
    const group = D.createElement('div'); group.className = 'key-group';
    group.dataset.ukpnSecondaryControl = 'true';
    const label = D.createElement('label'); label.className = 'key-item';
    const box = D.createElement('input'); box.type = 'checkbox';
    box.checked = state.enabled; box.addEventListener('change', () => setOn(box.checked));
    const title = D.createElement('span'); title.textContent = 'UKPN secondary substations (MV/LV)';
    title.style.color = '#35e6bb';
    const status = D.createElement('small'); status.setAttribute('role','status');
    status.style.display = 'block'; status.textContent = state.status;
    const credit = D.createElement('small'); credit.style.display = 'block';
    credit.textContent = 'UK Power Networks, CC BY 4.0; location screening only.';
    label.append(box,title); group.append(label,status,credit);
    host.append(group); controls.push({box,status});
  }
  function install() {
    const m = W.__GRIDATLAS_V9_MAP__;
    if (!m?.addSource) return;
    if (map !== m) { map = m; map.on('styledata', draw); }
    const main = D.getElementById('scada-ui-container');
    if (main?.querySelector('.key-group')) addControl(main);
    addControl(D.getElementById('fs-curtain-keys'));
  }
  NS.ukpnSecondary = Object.freeze({state,validate,setOn,install});
  const observer = new MutationObserver(install);
  observer.observe(D.documentElement,{childList:true,subtree:true});
  const timer = setInterval(() => {install(); if (map && controls.length) clearInterval(timer);},250);
  install();
})();
