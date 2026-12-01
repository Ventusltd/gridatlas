/* Native ukConfig extension, pinned UKPN transformer archive. No synthetic data. */
(() => {
  'use strict';
  const W = window;
  const ID = 'ukpn_secondary', ROUTE = '/gridatlas/ukpn-secondary-sites.map-ready';
  const ARCHIVE = 'https://raw.githubusercontent.com/Ventusltd/data-grid-gb/2502549fed826106c70865047a540a170dd68919/ukpn-secondary/ukpn-secondary-site-transformers.zip';
  const SHA = 'c75933d86f4872a5f54712c0a945c283bb9038323a2ae9567df51ba3ce1b75c5';
  const SOURCE = 'UK Power Networks secondary site transformers';
  // Published, immutable Parquet derivatives; source ZIP remains the independent oracle.
  const DATA = 'https://raw.githubusercontent.com/Ventusltd/data-grid-gb/1fd3185a258f528768ca9137b721e6ec65ea3551/ukpn-secondary/202612010912/';
  const MAP_FILE = 'grid_ukpn_secondary.parquet', DETAIL_FILE = 'ukpn_transformers.parquet';
  const pins = {
    [MAP_FILE]: {bytes:870439,sha:'32cb071845049e6955421baa31d59799f5e4c8a24d07271cca01f3833f644991'},
    [DETAIL_FILE]: {bytes:3930813,sha:'3c55aeebd0a92cee6fc53d4a13a99de3faf431565832c4dce1e513599fcf0c7e'}
  };
  const metrics = W.__GRIDATLAS_UKPN_DATA__ = {mapRequests:0,detailRequests:0,mapMs:null,detailMs:null,mapRows:null,sharedRuntime:false};
  async function sharedDatabase() {
    // The immutable bridge starts the one page-wide runtime after 400 kV readiness.
    // Do not instantiate another worker or WASM heap here.
    const until=performance.now()+30000;
    while(!W.__GRIDATLAS_DUCKDB_RUNTIME__?.promise && performance.now()<until)
      await new Promise(resolve=>W.setTimeout(resolve,50));
    const held=W.__GRIDATLAS_DUCKDB_RUNTIME__;
    if(!held?.promise)throw Error('UKPN shared DuckDB runtime unavailable');
    const {database}=await held.promise;
    metrics.sharedRuntime=true;
    return database;
  }
  async function registerPinned(database,name) {
    const pin=pins[name];
    if(name===MAP_FILE)metrics.mapRequests++;else metrics.detailRequests++;
    const response=await previousFetch(DATA+name,{cache:'force-cache',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Error('UKPN Parquet HTTP '+response.status);
    const bytes=new Uint8Array(await response.arrayBuffer());
    const digest=[...new Uint8Array(await W.crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    if(bytes.byteLength!==pin.bytes||digest!==pin.sha)throw Error('UKPN Parquet integrity mismatch: '+name);
    await database.registerFileBuffer(name,bytes);
  }
  let registeredDetails=null;
  async function detailsFor(site) {
    const start=performance.now(), database=await sharedDatabase();
    // Only acquire the full transformer register after a real high-zoom card selection.
    // Query one exact FLOC; never add the entire register to MapLibre properties.
    registeredDetails ||= registerPinned(database,DETAIL_FILE).catch(error=>{registeredDetails=null;throw error;});
    await registeredDetails;
    const connection=await database.connect();
    try {
      const escaped=String(site).replaceAll("'","''");
      const table=await connection.query("SELECT feature_json FROM read_parquet('"+DETAIL_FILE+"') WHERE site_id = '"+escaped+"' ORDER BY source_row");
      const scalar=v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.trim()?v:null;
      const distinct=new Map();
      for(const raw of table.toArray()){
        const row=typeof raw.toJSON==='function'?raw.toJSON():raw;
        const p=JSON.parse(String(row.feature_json)).properties;
        if(p.secondarysitefunctionallocation!==site)throw Error('UKPN detail identity mismatch');
        const detail=[p.transformerfunctionallocation,scalar(p.primarywinding),scalar(p.secondarywinding),scalar(p.onanrating),scalar(p.opvolts)];
        distinct.set(JSON.stringify(detail),detail);
      }
      metrics.detailMs=performance.now()-start;
      return [...distinct.values()];
    } finally {await connection.close();}
  }
  function normalize(raw) {
    if (raw?.type !== 'FeatureCollection' || raw.features?.length !== 74719)
      throw Error('UKPN source row count mismatch');
    const sites = new Map(), transformers = new Set();
    let points = 0;
    for (const f of raw.features) {
      const p = f.properties || {}, site = p.secondarysitefunctionallocation;
      if (typeof site !== 'string' || !site || typeof p.transformerfunctionallocation !== 'string' ||
          !['EPN','SPN','LPN'].includes(p.dno)) throw Error('UKPN identity invalid');
      transformers.add(p.transformerfunctionallocation);
      let s = sites.get(site);
      if (!s) {s = {site, dno:p.dno, coords:null, ids:new Set(), voltages:new Set(), details:new Map()}; sites.set(site,s);}
      if (s.dno !== p.dno) throw Error('UKPN conflicting network');
      s.ids.add(p.transformerfunctionallocation);
      // Retain distinct published values, not an arbitrary winner for duplicate FLOCs.
      const scalar=v=>typeof v==='number'&&Number.isFinite(v)||typeof v==='string'&&v.trim()?v:null;
      const detail=[p.transformerfunctionallocation,scalar(p.primarywinding),scalar(p.secondarywinding),scalar(p.onanrating),scalar(p.opvolts)];
      s.details.set(JSON.stringify(detail),detail);
      if (typeof p.primarywinding === 'number' && p.primarywinding > 0) s.voltages.add(p.primarywinding);
      if (f.geometry === null) continue;
      const c = f.geometry?.coordinates;
      if (f.geometry?.type !== 'Point' || !Array.isArray(c) || c.length !== 2 ||
          !c.every(Number.isFinite) || c[0] < -11 || c[0] > 3 || c[1] < 49.5 || c[1] > 61.5)
        throw Error('UKPN invalid point');
      points++;
      if (s.coords && (s.coords[0] !== c[0] || s.coords[1] !== c[1])) throw Error('UKPN conflicting site points');
      s.coords = c;
    }
    const features = [...sites.values()].filter(s=>s.coords).sort((a,b)=>a.site < b.site ? -1 : a.site > b.site ? 1 : 0).map(s=>({
      type:'Feature', id:s.site, geometry:{type:'Point',coordinates:s.coords},
      properties:{name:s.site, type:'Secondary substation (transformer register)', operator:'UK Power Networks ('+s.dno+')',
        voltage:[...s.voltages].sort((a,b)=>a-b).map(v=>v+' kV primary').join(', '),
        transformer_count:s.ids.size, ukpn_transformers:JSON.stringify([...s.details.values()]), source:'UK Power Networks secondary site transformers', asset_class:'secondary_substation'}
    }));
    if (sites.size !== 56309 || features.length !== 54558 || points !== 56685 || transformers.size !== 74712)
      throw Error('UKPN source closure mismatch');
    return {type:'FeatureCollection',features};
  }
  async function unpack(bytes) {
    const v = new DataView(bytes);
    if (bytes.byteLength !== 2068796 || v.getUint32(0,true) !== 0x04034b50 ||
        v.getUint16(6,true) !== 0 || v.getUint16(8,true) !== 8 ||
        v.getUint32(18,true) !== 2068618 || v.getUint32(22,true) !== 33070781)
      throw Error('UKPN archive structure mismatch');
    const start = 30 + v.getUint16(26,true) + v.getUint16(28,true);
    const stream = new Blob([bytes.slice(start,start+2068618)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const raw = await new Response(stream).arrayBuffer();
    if (raw.byteLength !== 33070781) throw Error('UKPN unpacked size mismatch');
    return normalize(JSON.parse(new TextDecoder().decode(raw)));
  }
  function extend(options) {
    if (!Array.isArray(options.config)) throw Error('GridAtlas ukConfig absent');
    if (options.config.flatMap(g=>g.layers).some(l=>l.id===ID)) return options;
    let found = false;
    const layer = {id:ID,label:'Secondary subs (UKPN)',color:'#35e6bb',type:'point',
      radius:['interpolate',['linear'],['zoom'],14,3,18,8],url:ROUTE,minzoom:14,preload:false};
    const config = options.config.map(g=>{
      if (!g.layers.some(l=>l.id==='11kv')) return g;
      found=true; return {...g,layers:[...g.layers.map(l=>l.id==='11kv'?{...l,minzoom:13,preload:false,label:'11 kV (OSM - quarantined)'}:l),layer]};
    });
    if (!found) throw Error('GridAtlas UK topology group absent');
    return {...options,config};
  }
  // Gate native checkbox activation before the native handler can enqueue work.
  // No second map, network queue or source is created. MapLibre still owns rendering.
  function installZoomGate() {
    const doc=W.document;
    if (!doc) return null;
    let map=null;
    const deferred=new Set();
    const controls=id=>[...doc.querySelectorAll('input[data-layer-id="'+id+'"]')];
    const main=()=>doc.querySelector('#scada-ui-container input[data-layer-id="'+ID+'"]');
    const eligible=()=>!!map && map.getZoom()>=14 && !!main()?.checked;
    const note=(input,message)=>{
      const label=input.closest('label');
      if (!label) return;
      let hint=label.querySelector('[data-ukpn-zoom-hint]');
      if (!hint) {
        hint=doc.createElement('small'); hint.dataset.ukpnZoomHint='1';
        hint.style.cssText='font-size:10px;color:#aaa;display:block;white-space:normal';
        label.appendChild(hint);
      }
      hint.textContent=message;
      hint.hidden=!message;
      hint.style.display=message?'block':'none';
    };
    function sync() {
      for (const input of controls('11kv')) {
        input.checked=false;input.disabled=true;
        note(input,'Historical OSM; not verified UKPN data');
      }
      for (const input of controls(ID)) note(input,input.checked && (!map || map.getZoom()<14)?'Zoom in to view (14+)':'');
      if (deferred.has(ID) && eligible()) {
        deferred.delete(ID);
        main().dispatchEvent(new W.Event('change',{bubbles:true}));
      }
    }
    // Extend only the native popup that the immutable engine already opened.
    // No second popup, map, or competing click-selection path.
    function augmentPopup() {
      const popup=map?.getContainer().querySelector('.maplibregl-popup-content');
      if (!popup) return;
      const heading=popup.querySelector('b');
      if (!heading || !popup.textContent.includes('Secondary substation (transformer register)')) return;
      if (map.getZoom()<14 || !main()?.checked) {W._closePopupKeepShape?.();return;}
      const feature=map.getSource('src-'+ID)?.serialize().data?.features?.find(f=>f.id===heading.textContent);
      if (!feature) return;
      let card=popup.querySelector('[data-ukpn-detail]');
      if (!card) {
        card=doc.createElement('section');card.dataset.ukpnDetail='1';
        card.style.cssText='font:12px/1.4 monospace;color:#ddd;background:#000;padding:6px;max-height:min(32vh,180px);overflow:auto;overflow-wrap:anywhere';
        card.setAttribute('aria-label','UKPN substation information');
        popup.appendChild(card);
      }
      const detailLevel=map.getZoom()>=16?'full':'summary';
      if (card.dataset.level===detailLevel && card.dataset.site===feature.id) return;
      card.dataset.level=detailLevel;card.dataset.site=feature.id;
      card.replaceChildren();
      const line=(label,value)=>{
        const item=doc.createElement('div');item.textContent=label+': '+(value??'Not supplied');card.appendChild(item);
      };
      const p=feature.properties;
      line('Transformer count',p.transformer_count);
      line('Location',feature.geometry.coordinates.map(v=>v.toFixed(6)).join(', ')+' (longitude, latitude)');
      if (detailLevel==='full') {
        const detailBox=doc.createElement('div');
        detailBox.textContent='Loading transformer records…';card.appendChild(detailBox);
        const current=()=>card.isConnected && card.dataset.level==='full' && card.dataset.site===feature.id && detailBox.isConnected && map.getZoom()>=16 && main()?.checked;
        detailsFor(feature.id).then(details=>{
          if(!current())return;
          if(new Set(details.map(row=>row[0])).size!==p.transformer_count)throw Error('UKPN transformer count mismatch');
          detailBox.replaceChildren();
          const add=(label,value)=>{const item=doc.createElement('div');item.textContent=label+': '+(value??'Not supplied');detailBox.appendChild(item);};
          const groups=new Map();
          for(const row of details){if(!groups.has(row[0]))groups.set(row[0],[]);groups.get(row[0]).push(row);}
          for(const [id,rows] of groups){
            add('Transformer FLOC',id);
            if(rows.length>1)add('Source records','Conflicting published values retained');
            for(const [,primary,secondary,rating,operating] of rows){
              add('Primary winding (source value)',primary);
              add('Secondary winding (source value)',secondary);
              add('ONAN rating (source value)',rating);
              add('Operating voltage (source value)',operating);
            }
          }
        }).catch(error=>{if(current())detailBox.textContent='Transformer details unavailable: '+String(error.message||error);});
      } else line('Transformer details','Zoom to 16 or higher');
      const credit=doc.createElement('a');
      credit.href='https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-secondary-site-transformers/';
      credit.target='_blank';credit.rel='noopener noreferrer';credit.style.color='#7eead0';
      credit.textContent='UK Power Networks · 27 Nov 2025 · CC BY 4.0';
      card.appendChild(credit);
      line('Interpretation','Installed ratings are not available capacity');
    }
    function bindMap() {
      if (map) return;
      map=W.__GRIDATLAS_V9_MAP__ || null;
      if (map) {map.on('load',sync);map.on('zoomend',()=>{sync();augmentPopup();});map.on('click',()=>W.setTimeout(augmentPopup,0));sync();}
    }
    doc.addEventListener('change',event=>{
      const input=event.target,id=input?.dataset?.layerId;
      if (id==='11kv') {
        event.stopImmediatePropagation();sync();return;
      }
      if (id!==ID) return;
      bindMap();
      if (!input.checked) {deferred.delete(ID);for(const c of controls(ID))c.checked=false;sync();augmentPopup();return;}
      if (!map || map.getZoom()<14) {
        event.stopImmediatePropagation();
        for(const c of controls(ID))c.checked=true;
        deferred.add(ID);sync();
      } else {deferred.delete(ID);sync();}
    },true);
    let frames=0;
    function attach() {bindMap();if(!map && ++frames<1200)W.requestAnimationFrame(attach);}
    attach();
    return {canAcquire:eligible, defer(){if(main()?.checked)deferred.add(ID);W.setTimeout(sync,0);}};
  }
  let zoomGate=null;
  const originalInit = W.initVentusMap;
  if (typeof originalInit !== 'function') throw Error('GridAtlas native init unavailable');
  W.initVentusMap = function(options) {zoomGate=installZoomGate();return originalInit.call(this,extend(options));};
  const previousFetch = W.fetch.bind(W);
  let pending = null;
  async function load() {
    const started=performance.now(), database=await sharedDatabase();
    await registerPinned(database,MAP_FILE);
    let connection;
    try {
      connection=await database.connect();
      const table=await connection.query("SELECT feature_id, geometry_json, properties_json FROM read_parquet('"+MAP_FILE+"') ORDER BY feature_index");
      const features=table.toArray().map(raw=>{
        const row=typeof raw.toJSON==='function'?raw.toJSON():raw;
        const id=String(row.feature_id), geometry=JSON.parse(String(row.geometry_json)), properties=JSON.parse(String(row.properties_json));
        if(!id||properties.name!==id||geometry.type!=='Point'||!geometry.coordinates?.every(Number.isFinite))throw Error('UKPN map row invalid');
        return {type:'Feature',id,geometry,properties};
      });
      if(features.length!==54558||new Set(features.map(f=>f.id)).size!==54558)throw Error('UKPN map closure mismatch');
      metrics.mapRows=features.length;metrics.mapMs=performance.now()-started;
      return {type:'FeatureCollection',features};
    } finally {
      try {if(connection)await connection.close();} finally {await database.dropFile(MAP_FILE);}
    }
  }
  W.fetch = async function(input,init) {
    const url = new URL(typeof input==='string'?input:input.url||input.href,W.location.href);
    if (url.origin!==W.location.origin || url.pathname!==ROUTE) return previousFetch(input,init);
    if (init?.signal?.aborted) throw new DOMException('Aborted','AbortError');
    // Recheck at native queue acquisition, in case zoom or visibility changed while queued.
    if (zoomGate && !zoomGate.canAcquire()) {zoomGate.defer();throw new DOMException('UKPN acquisition deferred until zoom 14','AbortError');}
    // Headers first, as in the streaming Parquet bridge; native hydrateLayer owns the UI.
    return new Response(new ReadableStream({start(controller){
      pending ||= load().finally(()=>{pending=null;});
      pending.then(fc=>{controller.enqueue(new TextEncoder().encode(JSON.stringify(fc)));controller.close();},
        error=>controller.error(error));
    }}),{headers:{'Content-Type':'application/geo+json','X-GridAtlas-Data-Plane':'PINNED_UKPN_PARQUET'}});
  };
  W.__GRIDATLAS_MODULES__ ||= {};
  W.__GRIDATLAS_MODULES__.ukpnSecondary = Object.freeze({normalize,unpack,extend,archive:ARCHIVE,sha256:SHA,source:SOURCE});
})();
