/* Native ukConfig extension, pinned UKPN transformer archive. No synthetic data. */
(() => {
  'use strict';
  const W = window;
  const ID = 'ukpn_secondary', ROUTE = '/gridatlas/ukpn-secondary-sites.map-ready';
  const ARCHIVE = 'https://raw.githubusercontent.com/Ventusltd/data-grid-gb/2502549fed826106c70865047a540a170dd68919/ukpn-secondary/ukpn-secondary-site-transformers.zip';
  const SHA = 'c75933d86f4872a5f54712c0a945c283bb9038323a2ae9567df51ba3ce1b75c5';
  const SOURCE = 'UK Power Networks secondary site transformers';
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
      if (!s) {s = {site, dno:p.dno, coords:null, ids:new Set(), voltages:new Set()}; sites.set(site,s);}
      if (s.dno !== p.dno) throw Error('UKPN conflicting network');
      s.ids.add(p.transformerfunctionallocation);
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
        transformer_count:s.ids.size, source:'UK Power Networks secondary site transformers', asset_class:'secondary_substation'}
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
      found=true; return {...g,layers:[...g.layers,layer]};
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
    const response = await previousFetch(ARCHIVE,{cache:'force-cache',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(25000)});
    if (!response.ok) throw Error('UKPN archive HTTP '+response.status);
    const bytes = await response.arrayBuffer();
    const hex = [...new Uint8Array(await W.crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
    if (hex !== SHA) throw Error('UKPN archive SHA-256 mismatch');
    // Keep the 33 MB source parse off the UI thread. Only the reduced map data returns.
    const code = 'const normalize='+normalize.toString()+';const unpack='+unpack.toString()+';onmessage=async e=>{try{postMessage({data:await unpack(e.data)})}catch(error){postMessage({error:String(error.message||error)})}}';
    const url = URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    let worker;
    try {
      worker = new Worker(url);
      return await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('UKPN worker timeout')),30000);
        worker.onmessage=e=>{clearTimeout(timer);e.data.error?reject(Error(e.data.error)):resolve(e.data.data);};
        worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message||'UKPN worker failed'));};
        worker.postMessage(bytes,[bytes]);
      });
    } finally {worker?.terminate();URL.revokeObjectURL(url);}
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
    }}),{headers:{'Content-Type':'application/geo+json','X-GridAtlas-Data-Plane':'PINNED_UKPN_ARCHIVE'}});
  };
  W.__GRIDATLAS_MODULES__ ||= {};
  W.__GRIDATLAS_MODULES__.ukpnSecondary = Object.freeze({normalize,unpack,extend,archive:ARCHIVE,sha256:SHA,source:SOURCE});
})();
