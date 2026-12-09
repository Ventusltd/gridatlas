import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {deriveCurrent,rerootForPreview} from '../release/lib.mjs';
const G='202612082107',P='202612062355',read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex');
const live=json('atlas/current.json'), old=json('atlas/manifests/'+P+'-composition.json'), man=json('atlas/manifests/'+G+'-composition.json'),pin=json('atlas/v/'+G+'/current.json');
assert.equal(pin.generation,G);assert.equal(man.previous_generation,P);
assert.equal(read('atlas/v/'+G+'/current.json').toString(),rerootForPreview(deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString())));
assert.deepEqual(man.shell,old.shell);assert.deepEqual(man.runtime_dependency_pins,old.runtime_dependency_pins);
assert.deepEqual(man.cartridge_order,old.cartridge_order);assert.equal(man.acceptance.full_application_copies_created,0);
for(const c of man.cartridges){const raw=read(resolve('atlas',c.path));assert.equal(sha(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);if(c.id!=='satnav-field-compass')assert.deepEqual(c,old.cartridges.find(x=>x.id===c.id),c.id);}
for(const p of man.runtime_dependency_pins){const raw=read(p.path);assert.equal(sha(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
const c=man.cartridges.find(x=>x.id==='satnav-field-compass');assert.equal(c.sha256,'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');assert.equal(c.generation,G);
assert.equal(read('atlas/v/'+G+'/index.html').toString(),read('atlas/v/'+P+'/index.html').toString());
if(live.generation===G){assert.equal(read('atlas/current.json').toString(),deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString()));assert.ok(read('STATE.md').toString().includes(G+' · '));}
else if(live.generation==='202612082246'){assert.equal(live.previous_generation,G);assert.deepEqual(live.cartridge_order,man.cartridge_order);for(const c of man.cartridges)if(c.id!=='satnav-field-compass')assert.deepEqual(live.cartridges.find(x=>x.id===c.id),c);const n=live.cartridges.find(x=>x.id==='satnav-field-compass');assert.equal(n.sha256,'dffacb87e709d737fff84757be0d0f0297dc6789b1023a3353ad5d1c8f76f7f4');assert.equal(sha(read(resolve('atlas',n.path))),n.sha256);}
else if(live.generation==='202612090340'){
 const successor=json('atlas/manifests/202612082246-composition.json');assert.equal(successor.previous_generation,G);assert.equal(live.previous_generation,'202612082246');assert.deepEqual(live.cartridge_order,man.cartridge_order);
 for(const c of man.cartridges)if(c.id!=='satnav-field-compass'){assert.deepEqual(successor.cartridges.find(x=>x.id===c.id),c);if(c.id!=='satnav-start-walk')assert.deepEqual(live.cartridges.find(x=>x.id===c.id),c);}
 const n=live.cartridges.find(x=>x.id==='satnav-field-compass');assert.deepEqual(n,successor.cartridges.find(x=>x.id===n.id));assert.equal(n.sha256,'dffacb87e709d737fff84757be0d0f0297dc6789b1023a3353ad5d1c8f76f7f4');assert.equal(sha(read(resolve('atlas',n.path))),n.sha256);
 const w=live.cartridges.find(x=>x.id==='satnav-start-walk');assert.equal(w.generation,'202612090340');assert.equal(w.sha256,'ebca4a3a36c12c6928b80d1900cb1e93733fde838910ca98b6ec9294796baf90');assert.equal(sha(read(resolve('atlas',w.path))),w.sha256);
 assert.equal(read('atlas/current.json').toString(),deriveCurrent(read('atlas/manifests/202612090340-composition.json').toString()));
}
else assert.equal(live.generation,P);
console.log('PASS circular steering composition: all inherited cartridge and runtime dependency hashes, immutable shell, pointer and loader retained');
