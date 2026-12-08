import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {deriveCurrent,rerootForPreview} from '../release/lib.mjs';
const G='202612082246',P='202612082107',read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex');
const live=json('atlas/current.json'), old=json('atlas/manifests/'+P+'-composition.json'), man=json('atlas/manifests/'+G+'-composition.json'),pin=json('atlas/v/'+G+'/current.json');
assert.equal(pin.generation,G);assert.equal(man.previous_generation,P);assert.ok([P,G].includes(live.generation));
assert.equal(read('atlas/v/'+G+'/current.json').toString(),rerootForPreview(deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString())));
assert.deepEqual(man.shell,old.shell);assert.deepEqual(man.runtime_dependency_pins,old.runtime_dependency_pins);assert.deepEqual(man.cartridge_order,old.cartridge_order);
for(const c of man.cartridges){const raw=read(resolve('atlas',c.path));assert.equal(sha(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);if(c.id!=='satnav-field-compass')assert.deepEqual(c,old.cartridges.find(x=>x.id===c.id),c.id);}
for(const p of man.runtime_dependency_pins){const raw=read(p.path);assert.equal(sha(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
assert.equal(man.cartridges.find(c=>c.id==='satnav-field-compass').sha256,'dffacb87e709d737fff84757be0d0f0297dc6789b1023a3353ad5d1c8f76f7f4');
assert.equal(read('atlas/v/'+G+'/index.html').toString(),read('atlas/v/'+P+'/index.html').toString());
if(live.generation===G){assert.equal(read('atlas/current.json').toString(),deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString()));assert.ok(read('STATE.md').toString().includes(G+' · '));}
console.log('PASS classic compass composition, predecessor/successor identity, inherited cartridge and runtime hashes');
