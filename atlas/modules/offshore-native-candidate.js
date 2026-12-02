/* Candidate only: install after the immutable engine, before initVentusMap.
 * The existing Satellite radio and l-sat source are untouched. Native outlines
 * use the existing layer controls, hydration queue, map and shared DuckDB.
 * No pin manifest means no installation and no network traffic. */
(function (root) {
  'use strict';
  const SPEC=Object.freeze([
    {id:'uk_offshore_wind_lease',label:'Crown Estate wind leases',color:'#41d4b2'},
    {id:'uk_offshore_wind_export_agreement',label:'Crown Estate export agreements',color:'#f6b85a'},
    {id:'scot_offshore_wind_agreement',label:'Crown Estate Scotland wind agreements',color:'#75b7ff'}
  ]);
  const route=id=>'/gridatlas/offshore/'+id+'.map-ready';
  function validatePins(pins) {
    if(!pins||Object.keys(pins).length!==SPEC.length) throw Error('Offshore pins absent or incomplete');
    for(const {id} of SPEC){
      const p=pins[id];
      if(!p||!/^https:\/\/raw\.githubusercontent\.com\/Ventusltd\/data-grid-gb\/[a-f0-9]{40}\/[A-Za-z0-9_./-]+\.parquet$/.test(p.url)
        ||new URL(p.url).pathname.split('/').includes('..')
        ||!Number.isSafeInteger(p.bytes)||p.bytes<=0||p.bytes>4*1024*1024
        ||!Number.isSafeInteger(p.count)||p.count<=0||! /^[a-f0-9]{64}$/.test(p.sha256)
        ||typeof p.attribution!=='string'||!p.attribution.trim()
        ||p.redistributionReviewed!==true) throw Error('Invalid or unapproved offshore pin: '+id);
    }
    return pins;
  }
  function extend(options) {
    if(!Array.isArray(options?.config)) throw Error('Missing native config');
    const ids=new Set(options.config.flatMap(g=>g.layers.map(l=>l.id)));
    if(SPEC.some(s=>ids.has(s.id))) throw Error('Duplicate offshore native layer');
    return {...options,config:[...options.config,{group:'Offshore Wind',layers:SPEC.map(s=>({
      ...s,type:'line',width:2,url:route(s.id),minzoom:5,preload:false
    }))}]};
  }
  function features(rows,id,pin){
    const seen=new Set();
    const result=rows.map(raw=>{
      const r=typeof raw.toJSON==='function'?raw.toJSON():raw;
      const fid=String(r.feature_id);
      const g=JSON.parse(String(r.geometry_json)),p=JSON.parse(String(r.properties_json));
      if(!fid.startsWith(id+':')||seen.has(fid)||!['Polygon','MultiPolygon'].includes(g?.type)||!p||Array.isArray(p)||typeof p!=='object')
        throw Error('Invalid offshore record');
      seen.add(fid);
      return {type:'Feature',id:fid,geometry:g,properties:{...p,source:pin.attribution,asset_class:'offshore_agreement'}};
    });
    if(result.length!==pin.count) throw Error('Offshore row count mismatch');
    return {type:'FeatureCollection',features:result};
  }
  function install(w,input){
    const pins=validatePins(input);
    if(typeof w.initVentusMap!=='function') throw Error('Native engine not available');
    const original=w.initVentusMap, previousFetch=w.fetch.bind(w),pending=new Map();
    async function load(id){
      const pin=pins[id], filename='offshore-'+id+'.parquet';
      const runtime=w.__GRIDATLAS_DUCKDB_RUNTIME__;
      if(!runtime?.promise)throw Error('Shared DuckDB runtime unavailable; retry after map readiness');
      const {database}=await runtime.promise;
      const response=await previousFetch(pin.url,{credentials:'omit',redirect:'error',cache:'force-cache',signal:AbortSignal.timeout(30000)});
      if(!response.ok)throw Error('Offshore HTTP '+response.status);
      const bytes=new Uint8Array(await response.arrayBuffer());
      const sha=[...new Uint8Array(await w.crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
      if(bytes.byteLength!==pin.bytes||sha!==pin.sha256)throw Error('Offshore integrity mismatch');
      await database.registerFileBuffer(filename,bytes);
      let conn;
      try{
        conn=await database.connect();
        const t=await conn.query("SELECT feature_id, geometry_json, properties_json FROM read_parquet('"+filename+"') ORDER BY feature_id");
        return features(t.toArray(),id,pin);
      }finally{
        try{if(conn)await conn.close();}finally{await database.dropFile(filename);}
      }
    }
    w.initVentusMap=function(options){return original.call(this,extend(options));};
    w.fetch=async function(input,init){
      const u=new URL(typeof input==='string'?input:input.url||input.href,w.location.href);
      const spec=SPEC.find(s=>u.pathname===route(s.id));
      if(u.origin!==w.location.origin||!spec)return previousFetch(input,init);
      if(init?.signal?.aborted)throw new DOMException('Aborted','AbortError');
      const id=spec.id;
      if(!pending.has(id))pending.set(id,load(id).finally(()=>pending.delete(id)));
      const fc=await pending.get(id);
      if(init?.signal?.aborted)throw new DOMException('Aborted','AbortError');
      return new Response(JSON.stringify(fc),{headers:{'Content-Type':'application/geo+json'}});
    };
  }
  const api={SPEC,validatePins,extend,features,install};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else if(root.__GRIDATLAS_OFFSHORE_PINS__)install(root,root.__GRIDATLAS_OFFSHORE_PINS__);
})(typeof window!=='undefined'?window:globalThis);
