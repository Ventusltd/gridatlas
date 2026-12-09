import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {deriveCurrent,rerootForPreview} from '../release/lib.mjs';
const G='202612090340',P='202612082246',read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex');
const man=json('atlas/manifests/'+G+'-composition.json'),old=json('atlas/manifests/'+P+'-composition.json');
assert.equal(man.previous_generation,P);assert.deepEqual(man.shell,old.shell);assert.deepEqual(man.cartridge_order,old.cartridge_order);
assert.equal(read('atlas/v/'+G+'/current.json').toString(),rerootForPreview(deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString())));
assert.equal(read('atlas/v/'+G+'/index.html').toString(),read('atlas/v/'+P+'/index.html').toString());
assert.deepEqual(man.runtime_dependency_pins.slice(0,-1),old.runtime_dependency_pins);
assert.equal(man.runtime_dependency_pins.at(-1).path,'tools/satnav/guidance/local-survey-turn.mjs');
for(const c of man.cartridges){const raw=read(resolve('atlas',c.path));assert.equal(sha(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);if(c.id!=='satnav-start-walk')assert.deepEqual(c,old.cartridges.find(x=>x.id===c.id),c.id);}
for(const p of man.runtime_dependency_pins){const raw=read(p.path);assert.equal(sha(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
let source=read('atlas/modules/202612040110-orient17b-walk.js').toString();
assert.equal(sha(source),'48156ea8d0dfdc5e18297e998400eaea2269c9bf122054d608b9e4ce6f28376d');
for(const {old,replacement} of json('tools/satnav/steering/202612090340-survey-edits.json')){assert.equal(source.split(old).length,2);source=source.replace(old,()=>replacement);}
assert.equal(source,read('atlas/modules/202612090340-local-survey-walk.js').toString());
const live=json('atlas/current.json');
if(live.generation===G){
 assert.equal(read('atlas/current.json').toString(),deriveCurrent(read('atlas/manifests/'+G+'-composition.json').toString()));
 assert.ok(read('STATE.md').toString().includes(G+' · '));
}
console.log('PASS local survey candidate exact source reproduction and inherited compass/runtime pins');
