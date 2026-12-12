import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {deriveCurrent,rerootForPreview} from '../release/lib.mjs';
const G='202612120950',P='202612120208',read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex');
const raw=read('atlas/manifests/'+G+'-composition.json').toString(),m=JSON.parse(raw),base=json('atlas/manifests/'+P+'-composition.json');
assert.equal(m.previous_generation,P);
assert.equal(read('atlas/v/'+G+'/current.json').toString(),rerootForPreview(deriveCurrent(raw)));
assert.deepEqual(read('atlas/v/'+G+'/index.html'),read('atlas/index.html'));
assert.deepEqual(m.cartridge_order,base.cartridge_order);
assert.deepEqual(m.shell,base.shell);
for(const c of m.cartridges){const b=read('atlas/'+c.path);assert.equal(sha(b),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);if(c.id!=='satnav-start-walk')assert.deepEqual(c,base.cartridges.find(x=>x.id===c.id),c.id);}
for(const d of m.runtime_dependency_pins){const b=read(d.path);assert.equal(sha(b),d.sha256,d.path);assert.equal(b.length,d.bytes,d.path);}
const prior=read('atlas/modules/'+P+'-satnav-start-walk.js').toString();
assert.equal(prior.split('cc001-walking-pilot-testcode03.mjs').length,2);
assert.equal(read('atlas/modules/202612120950-satnav-start-walk.js').toString(),prior.replace('cc001-walking-pilot-testcode03.mjs','cc001-walking-pilot-segment-candidate.mjs'));
await import('../satnav/regional/cc001-walking-segment-snap.test.mjs');
console.log('PASS segment snapping composition; prior release and all other cartridges retained');
