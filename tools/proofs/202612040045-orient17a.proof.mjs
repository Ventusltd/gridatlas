import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const gen='202612040045',base='atlas/v/'+gen,old='atlas/v/202612032137',read=p=>readFileSync(p),j=JSON.parse(read(base+'/current.json')),prev=JSON.parse(read(old+'/current.json')),m=JSON.parse(read('atlas/manifests/'+gen+'-composition.json'));
assert.equal(j.composition_version,'v9.211');assert.equal(j.generation,gen);
assert.deepEqual(j.cartridge_order,prev.cartridge_order);assert.deepEqual(read(base+'/index.html'),read(old+'/index.html'));
assert.deepEqual(j.shell,prev.shell);
for(const c of j.cartridges){const b=read(resolve(base,c.path));assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);const d=m.cartridges.find(x=>x.id===c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(!['satnav-waypoint-map','satnav-field-compass','satnav-start-walk'].includes(c.id))assert.deepEqual(c,prev.cartridges.find(x=>x.id===c.id));}
for(const c of j.runtime_dependency_pins){const b=read(c.path);assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,c.path);assert.equal(b.length,c.bytes,c.path);}
assert.deepEqual(j.runtime_dependency_pins.slice(0,prev.runtime_dependency_pins.length),prev.runtime_dependency_pins);
const {regionalConfig}=await import('../satnav/regional/regional-config.mjs');assert.equal(regionalConfig.endpoint,null);assert.equal(regionalConfig.graphRevision,null);
console.log('ORIENT17A V9.211 composition and pinned dependencies PASS (not functional acceptance)');
