import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const gen='202612040409',base='atlas/v/'+gen,prior='atlas/v/202612040240';
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p));
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
const changed=new Set(['satnav-waypoint-map','g203-compact-dock']);
const hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(a.composition_version,'v9.218');assert.equal(a.generation,gen);assert.equal(a.previous_generation,b.generation);assert.equal(m.generation,gen);assert.deepEqual(a.shell,b.shell);assert.deepEqual(a.cartridge_order,b.cartridge_order);assert.deepEqual(a.runtime_dependency_pins,b.runtime_dependency_pins);assert.equal(a.cartridges.length,19);assert.equal(a.runtime_dependency_pins.length,53);assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(!changed.has(c.id))assert.deepEqual(c,b.cartridges.find(x=>x.id===c.id));else assert.notEqual(c.sha256,b.cartridges.find(x=>x.id===c.id).sha256);}
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
assert.equal(json('atlas/current.json').composition_version,'v9.197');console.log('CIA-001 V9.218 composition: 19 cartridges, 53 dependency pins, two runtime substitutions; production pointer V9.197.');
