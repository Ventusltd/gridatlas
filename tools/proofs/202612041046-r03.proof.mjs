import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const gen='202612041046',base='atlas/v/'+gen,prior='atlas/v/202612041045';
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),hash=b=>createHash('sha256').update(b).digest('hex');
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
assert.equal(a.composition_version,'v9.220');assert.equal(a.previous_generation,b.generation);assert.equal(m.generation,gen);assert.equal(m.acceptance,'UNVERIFIED');
assert.deepEqual(a.shell,b.shell);assert.deepEqual(a.cartridge_order,b.cartridge_order);assert.equal(a.cartridges.length,19);assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(c.id!=='satnav-start-walk')assert.deepEqual(c,b.cartridges.find(x=>x.id===c.id));}
const w=j=>read(resolve(j===a?base:prior,j.cartridges.find(x=>x.id==='satnav-start-walk').path)).toString();
assert.equal(w(a),w(b).replace('tools/satnav/walk/orient17a-v9212-direct.mjs','tools/satnav/walk/kuiper-r03-direct.mjs'));
assert.deepEqual(a.runtime_dependency_pins.slice(0,-1),b.runtime_dependency_pins);
assert.deepEqual(m.runtime_dependency_pins,a.runtime_dependency_pins);
assert.equal(a.runtime_dependency_pins.at(-1).path,'tools/satnav/walk/kuiper-r03-direct.mjs');
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
assert.equal(json('atlas/current.json').composition_version,'v9.197');
console.log('V9.220 staged composition: 19 cartridges; one walking import substitution; one additional dependency pin; V9.197 production unchanged.');
