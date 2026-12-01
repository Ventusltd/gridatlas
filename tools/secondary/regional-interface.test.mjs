import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {buildRegional,assertDataBoundary,patchNativeEngine,readPinnedEngine} from './regional-interface.mjs';
const {engine,data,card}=buildRegional();
test('historical menu interference is rejected; new adapter is DOM-free',()=>{
  assert.throws(()=>assertDataBoundary(fs.readFileSync(new URL('./src/202612010912-native-layer.js',import.meta.url),'utf8')));
  assert.doesNotThrow(()=>assertDataBoundary(data));
  assert.doesNotMatch(card,/stopImmediatePropagation|dispatchEvent|\.checked\s*=|\.disabled\s*=/);
});
test('native registration preserves unrelated rows, both opt-in at zoom 7',()=>{
  const W={fetch(){},initVentusMap:o=>o};
  vm.runInNewContext(data,{window:W});
  const unrelated={id:'400',label:'400 kV'};
  const old={id:'11kv',label:'11kV (UKPN)',color:'#ff00ff',url:'historical.geojson'};
  const original={config:[{group:'Grid',layers:[unrelated,old]}]};
  const result=W.initVentusMap(original);
  const [a,b,c]=result.config[0].layers;
  assert.equal(a,unrelated);assert.equal(original.config[0].layers.length,2);
  assert.equal(b.url,old.url);assert.equal(b.color,old.color);
  assert.equal(c.id,'ukpn_secondary');assert.notEqual(c.color,b.color);
  for(const l of [b,c]){assert.equal(l.minzoom,7);assert.equal(l.acquireMinZoom,7);assert.equal(l.preload,false);}
  assert.equal(W.initVentusMap(result),result);
});
test('engine patch refuses unrecognised baseline',()=>assert.throws(()=>patchNativeEngine('invalid')));
test('regional engine preserves the exact assembled production predecessor outside the acquisition section',()=>{
  const predecessor=readPinnedEngine();
  const start='    function handleLayerToggle(layerId, isVisible) {';
  const end="    map.on('load', () => {\n        buildDOM();";
  assert.ok(predecessor.includes('substation-intelligence-v9-63'));
  assert.ok(predecessor.includes('202609031958-menu-bar.js'));
  assert.ok(predecessor.includes('202609051624-teleprint-controls.js'));
  const before=predecessor.indexOf(start), after=predecessor.indexOf(end);
  assert.ok(before>=0&&after>before);
  assert.ok(engine.startsWith(predecessor.slice(0,before)));
  assert.ok(engine.endsWith(predecessor.slice(after)));
  assert.equal(engine,patchNativeEngine(predecessor));
});
function harness(){
  let zoom=6.99,requests=[],queue=[],visibility=new Map(),events=new Map();
  const cfg=new Map([['11kv',{url:'old',acquireMinZoom:7}],['ukpn_secondary',{url:'new',acquireMinZoom:7}],['solar',{url:'solar'}]]);
  const states=Object.fromEntries([...cfg.keys()].map(id=>[id,{loaded:false,loading:false}]));
  const map={getZoom:()=>zoom,getLayer:id=>id.endsWith('-glow')?null:{},setLayoutProperty:(id,k,v)=>visibility.set(id,v),getSource:()=>({setData(){}}),on:(id,fn)=>events.set(id,fn)};
  const start=engine.indexOf('    const regionalSelected = new Set();');
  const end=engine.indexOf('    // ── Map Load',start);
  const zStart=engine.indexOf("    map.on('zoomend', () => {",end);
  const zEnd=engine.indexOf("    map.on('load', () => {",zStart);
  assert.ok(start>=0&&end>start&&zStart>end&&zEnd>zStart);
  const context={map,layerConfigById:cfg,RUNTIME_STATE:states,statusMode:false,_visibleInteractiveIds:[],_visibleHoverIds:[],REPD_IDS:[],TRANSIT_IDS:[],TRANSIT_SOURCE_MAP:{},updateUIState(){},console,networkQueue:{add:fn=>new Promise((resolve,reject)=>queue.push(()=>fn().then(resolve,reject)))},fetchAndParseGeoJSON:async url=>{requests.push(url);return [{properties:{}}]}};
  const control=vm.runInNewContext(engine.slice(start,end)+engine.slice(zStart,zEnd)+';({toggle:handleLayerToggle})',context);
  return {requests,states,visibility,toggle:control.toggle,zoom(v){zoom=v;events.get('zoomend')();},async drain(){while(queue.length)await queue.shift()();}};
}
test('independent selection below zoom 7, simultaneous load, cache across zoom',async()=>{
  const h=harness();h.toggle('11kv',true);h.toggle('ukpn_secondary',true);await h.drain();
  assert.deepEqual(h.requests,[]);h.zoom(7);await h.drain();
  assert.deepEqual(h.requests,['old','new']);h.zoom(6.99);h.zoom(7);await h.drain();
  assert.deepEqual(h.requests,['old','new']);h.toggle('11kv',false);
  assert.equal(h.visibility.get('l-11kv'),'none');assert.equal(h.visibility.get('l-ukpn_secondary'),'visible');
});
test('deselection before threshold and queue-time eligibility changes',async()=>{
  const h=harness();h.toggle('11kv',true);h.toggle('11kv',false);h.zoom(7);await h.drain();
  assert.deepEqual(h.requests,[]);h.toggle('ukpn_secondary',true);h.zoom(6.99);await h.drain();
  assert.deepEqual(h.requests,[]);assert.equal(h.states.ukpn_secondary.loading,false);
  h.zoom(7);await h.drain();assert.deepEqual(h.requests,['new']);
});
test('unrelated native layers retain immediate acquisition',async()=>{
  const h=harness();h.toggle('solar',true);await h.drain();assert.deepEqual(h.requests,['solar']);
});
