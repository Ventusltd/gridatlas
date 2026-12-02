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
      radius:['interpolate',['linear'],['zoom'],7,1,9,1.5,12,2.5,14,4,16,6,18,8],url:ROUTE,minzoom:7,acquireMinZoom:7,preload:false};
    const config = options.config.map(g=>{
      if (!g.layers.some(l=>l.id==='11kv')) return g;
      found=true; return {...g,layers:[...g.layers.map(l=>l.id==='11kv'?{...l,minzoom:7,acquireMinZoom:7,preload:false,label:'11 kV (OSM)',radius:['interpolate',['linear'],['zoom'],7,1,9,1.5,12,2.5,14,4,16,6,18,8]}:l),layer]};
    });
    if (!found) throw Error('GridAtlas UK topology group absent');
    return {...options,config};
  }
  const originalInit = W.initVentusMap;
  if (typeof originalInit !== 'function') throw Error('GridAtlas native init unavailable');
  W.initVentusMap = function(options) {return originalInit.call(this,extend(options));};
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
    // Headers first, as in the streaming Parquet bridge; native hydrateLayer owns the UI.
    return new Response(new ReadableStream({start(controller){
      pending ||= load().finally(()=>{pending=null;});
      pending.then(fc=>{controller.enqueue(new TextEncoder().encode(JSON.stringify(fc)));controller.close();},
        error=>controller.error(error));
    }}),{headers:{'Content-Type':'application/geo+json','X-GridAtlas-Data-Plane':'PINNED_UKPN_PARQUET'}});
  };
  // G203: validated numeric viewport predicates; existing pinned Parquet only.
// G203-05: bounded query candidate for the existing pinned map parquet.
// Not wired to native hydration: the native source/cache lifecycle must be validated first.
// Numeric-only validated predicates; no invented coordinates, LIMIT or source replacement.
function viewportBounds(west,south,east,north,padding=0.15) {
  if (![west,south,east,north,padding].every(Number.isFinite) || south>north || south < -90 || north > 90 || padding<0 || padding>1) throw new RangeError('Invalid viewport');
  let width=east-west;
  if(width<0) width=((width%360)+360)%360;
  const latitudePad=(north-south)*padding;
  const lo=Math.max(-90,south-latitudePad), hi=Math.min(90,north+latitudePad);
  const padded=width*(1+2*padding);
  if(padded>=360) return {south:lo,north:hi,intervals:[[-180,180]]};
  const rawStart=west-width*padding;
  const start=rawStart>=-180&&rawStart<180?rawStart:(((rawStart+180)%360)+360)%360-180;
  const end=start+padded;
  // Round outward to avoid excluding boundary points through longitude wrapping.
  const outward=(a,z)=>[Math.max(-180,Math.floor((a-1e-12)*1e9)/1e9),Math.min(180,Math.ceil((z+1e-12)*1e9)/1e9)];
  return {south:lo,north:hi,intervals:end<=180?[outward(start,end)]:[outward(start,180),outward(-180,end-360)]};
}
function viewportSQL(west,south,east,north,padding=0.15) {
  const b=viewportBounds(west,south,east,north,padding);
  const lng=b.intervals.map(([a,z])=>`(lon BETWEEN ${a} AND ${z})`).join(' OR ');
  return `WITH points AS (SELECT feature_index, feature_id, geometry_json, properties_json,
  TRY_CAST(json_extract(geometry_json,'$.coordinates[0]') AS DOUBLE) AS lon,
  TRY_CAST(json_extract(geometry_json,'$.coordinates[1]') AS DOUBLE) AS lat
  FROM read_parquet('grid_ukpn_secondary.parquet'))
SELECT feature_id, geometry_json, properties_json FROM points
WHERE lat BETWEEN ${b.south} AND ${b.north} AND (${lng})
ORDER BY feature_index`;
}
function includesPoint(b,lon,lat) { return lat>=b.south && lat<=b.north && b.intervals.some(([a,z])=>lon>=a && lon<=z); }

  let registeredMap=null;
  async function viewportFeatures(west,south,east,north) {
    const started=performance.now(), database=await sharedDatabase();
    // Keep only the small compressed map file registered, not a global GeoJSON collection.
    registeredMap ||= registerPinned(database,MAP_FILE).catch(error=>{registeredMap=null;throw error;});
    await registeredMap;
    const connection=await database.connect();
    try {
      const bounds=viewportBounds(west,south,east,north);
      const table=await connection.query(viewportSQL(west,south,east,north));
      const features=[],seen=new Set();
      for(const raw of table.toArray()){
        const row=typeof raw.toJSON==='function'?raw.toJSON():raw;
        const id=String(row.feature_id),geometry=JSON.parse(String(row.geometry_json)),properties=JSON.parse(String(row.properties_json));
        if(!id||seen.has(id)||properties.name!==id||geometry.type!=='Point'||!geometry.coordinates?.every(Number.isFinite)||!includesPoint(bounds,...geometry.coordinates))throw Error('UKPN viewport row invalid');
        seen.add(id);features.push({type:'Feature',id,geometry,properties});
      }
      if(features.length>54558)throw Error('UKPN viewport row closure exceeded');
      metrics.mapRows=features.length;metrics.mapMs=performance.now()-started;
      metrics.viewportQueries=(metrics.viewportQueries||0)+1;metrics.maxViewportRows=Math.max(metrics.maxViewportRows||0,features.length);
      return features;
    } finally {await connection.close();}
  }
  W.__GRIDATLAS_MODULES__ ||= {};
  W.__GRIDATLAS_MODULES__.ukpnSecondary = Object.freeze({normalize,unpack,extend,detailsFor,viewportFeatures,archive:ARCHIVE,sha256:SHA,source:SOURCE});
})();
