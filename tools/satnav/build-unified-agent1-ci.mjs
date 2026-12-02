// Build an isolated, disposable CI composition; never change production or a released generation.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const root=fileURLToPath(new URL('../../',import.meta.url));
const base=resolve(root,'atlas/v/202612012118');
const out=resolve(root,'atlas/v/satnav-unified-agent1-ci');
const read=p=>readFileSync(p);
const sha=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(read(resolve(base,'current.json')));
assert.equal(manifest.composition_version,'v9.200');
assert.equal(manifest.generation,'202612012118');
const old=manifest.cartridges.find(c=>c.id==='satnav-waypoint-map');
assert.ok(old);
const modulePath='../../modules/satnav-unified-waypoint-map-agent1.js';
const bytes=read(resolve(out,modulePath));
Object.assign(old,{path:modulePath,sha256:sha(bytes),bytes:bytes.length,source:'Agent 1 unified shell derivative'});
// Reuse native search via a new derivative; never modify the historical cartridge.
const search=manifest.cartridges.find(c=>c.id==='uk-gazetteer-flyto');
assert.ok(search);
const searchPath='../../modules/unified-native-gazetteer.js';
const searchBytes=read(resolve(out,searchPath));
Object.assign(search,{path:searchPath,sha256:sha(searchBytes),bytes:searchBytes.length,source:'V9.201 native gazetteer derivative'});
// Dynamic ES modules are pinned dependencies, not classic-script cartridges.
for(const path of ['atlas/modules/unified-layer-catalogue.mjs','atlas/modules/unified-layer-search-ui.mjs','atlas/modules/unified-destination-contract.mjs']){
 const b=read(resolve(root,path));
 assert.ok(!manifest.runtime_dependency_pins.some(p=>p.path===path));
 manifest.runtime_dependency_pins.push({path,sha256:sha(b),bytes:b.length});
}
// The standalone field curtain hijacks the native dashboard. In unified mode
// retain the original GridAtlas dashboard and fullscreen layer bridge.
assert.ok(manifest.cartridge_order.includes('satnav-field-layers'));
manifest.cartridges=manifest.cartridges.filter(c=>c.id!=='satnav-field-layers');
manifest.cartridge_order=manifest.cartridge_order.filter(id=>id!=='satnav-field-layers');
const seen=new Set();
for(const id of manifest.cartridge_order){
 const entry=manifest.cartridges.find(c=>c.id===id);
 assert.ok(entry&&!seen.has(id),id);
 if(entry.slot==='after-cartridge')assert.ok(seen.has(entry.after),id+' anchor');
 const b=read(resolve(out,entry.path));
 assert.equal(sha(b),entry.sha256,id+' SHA-256');
 if(entry.bytes!==undefined)assert.equal(b.length,entry.bytes,id+' bytes');
 seen.add(id);
}
for(const pin of manifest.runtime_dependency_pins||[]){
 const b=read(resolve(root,pin.path));
 assert.equal(sha(b),pin.sha256,pin.path);
 assert.equal(b.length,pin.bytes,pin.path);
}
manifest.generation='satnav-unified-agent1-ci';
manifest.previous_generation='202612012118';
manifest.composition_id='satnav-unified-agent1-ci';
manifest.composition_note='Unpublished Agent 1 integration test; original native shell and collapsible SatNav.';
manifest.owner_test_mode='ci-only';
delete manifest.composition_manifest;
assert.ok(!existsSync(out),'Refusing to overwrite existing candidate');
mkdirSync(out,{recursive:true});
writeFileSync(resolve(out,'index.html'),read(resolve(base,'index.html')));
writeFileSync(resolve(out,'current.json'),JSON.stringify(manifest,null,1)+'\n');
console.log('Verified '+seen.size+' cartridge hashes and created '+out);
