import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {inflateRawSync} from 'node:zlib';
const source=fs.readFileSync(new URL('../../atlas/modules/202612010912-ukpn-secondary-substations.js',import.meta.url),'utf8');
let config;
const original=[{group:'Topology (GeoJSON)',layers:[{id:'11kv'},{id:'subs'}]}];
const window={initVentusMap:o=>{config=o.config;},fetch:()=>{},location:{href:'https://ventusltd.github.io/gridatlas/atlas/',origin:'https://ventusltd.github.io'}};
vm.runInNewContext(source,{window,Map,Set,URL});
const api=window.__GRIDATLAS_MODULES__.ukpnSecondary;
window.initVentusMap({config:original});
assert.equal(config[0].layers.length,3);
assert.equal(original[0].layers.length,2);
assert.equal(config[0].layers[2].id,'ukpn_secondary');
assert.equal(config[0].layers[2].preload,false);
assert.equal(config[0].layers[2].minzoom,14);
assert.equal(config[0].layers[0].minzoom,13);
assert.equal(config[0].layers[0].preload,false);
assert.match(config[0].layers[0].label,/quarantined/);
assert.throws(()=>api.extend({config:[]}));
assert.throws(()=>api.normalize({type:'FeatureCollection',features:[]}));
const r=await fetch(api.archive,{signal:AbortSignal.timeout(30000)});
assert.equal(r.ok,true);
const b=Buffer.from(await r.arrayBuffer());
assert.equal(createHash('sha256').update(b).digest('hex'),api.sha256);
assert.equal(b.length,2068796);
const start=30+b.readUInt16LE(26)+b.readUInt16LE(28);
const raw=JSON.parse(inflateRawSync(b.subarray(start,start+b.readUInt32LE(18))).toString('utf8'));
const fc=api.normalize(raw);
assert.equal(fc.features.length,54558);
assert.equal(new Set(fc.features.map(f=>f.id)).size,54558);
assert.ok(fc.features.every(f=>f.geometry.type==='Point'));
assert.ok(fc.features.every(f=>!Object.hasOwn(f.properties,'capacity')));
const rawBySite=new Map();
for(const f of raw.features){
  const p=f.properties;
  if(!rawBySite.has(p.secondarysitefunctionallocation))rawBySite.set(p.secondarysitefunctionallocation,new Set());
  rawBySite.get(p.secondarysitefunctionallocation).add(p.transformerfunctionallocation);
}
let count=0;
for(const f of fc.features){
  const details=JSON.parse(f.properties.ukpn_transformers);
  assert.equal(new Set(details.map(d=>d[0])).size,f.properties.transformer_count);
  assert.equal(f.properties.transformer_count,rawBySite.get(f.id).size);
  assert.ok(details.every(d=>rawBySite.get(f.id).has(d[0])&&d.length===5));
  count+=details.length;
}
assert.ok(count>=54558);
console.log('UKPN native config and real archive: 17 baseline assertions plus all-site transformer identity/detail checks passed.');

const candidate=JSON.parse(fs.readFileSync(new URL('../../atlas/v/202612010912/current.json',import.meta.url),'utf8'));
const predecessor=JSON.parse(fs.readFileSync(new URL('../../atlas/v/202611222343/current.json',import.meta.url),'utf8'));
assert.deepEqual(candidate.cartridges.slice(0,-1),predecessor.cartridges);
assert.deepEqual(candidate.cartridge_order,[...predecessor.cartridge_order,'ukpn-secondary-substations']);
assert.equal(createHash('sha256').update(source).digest('hex'),candidate.cartridges.at(-1).sha256);
assert.equal(fs.readFileSync(new URL('../secondary/src/202612010912-native-layer.js',import.meta.url),'utf8'),source);
console.log('PASS exact predecessor pins and deterministic source bytes');
