import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {deriveCurrent,rerootForPreview} from '../release/lib.mjs';
const G='202612120102',P='202612082107',read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),sha=b=>createHash('sha256').update(b).digest('hex');
const raw=read('atlas/manifests/'+G+'-composition.json').toString(),m=JSON.parse(raw),base=json('atlas/manifests/'+P+'-composition.json');
assert.equal(m.previous_generation,P);
assert.equal(m.acceptance.full_application_copies_created,0);
assert.equal(read('atlas/v/'+G+'/current.json').toString(),rerootForPreview(deriveCurrent(raw)));
assert.deepEqual(read('atlas/v/'+G+'/index.html'),read('atlas/index.html'));
assert.deepEqual(m.cartridge_order,base.cartridge_order);
assert.deepEqual(m.shell,base.shell);
for(const c of m.cartridges){const b=read('atlas/'+c.path);assert.equal(sha(b),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);if(!['satnav-waypoint-map','satnav-start-walk','satnav-field-compass'].includes(c.id))assert.deepEqual(c,base.cartridges.find(x=>x.id===c.id),c.id);}
for(const d of m.runtime_dependency_pins){const b=read(d.path);assert.equal(sha(b),d.sha256,d.path);assert.equal(b.length,d.bytes,d.path);}
assert.equal(m.cartridges.find(c=>c.id==='satnav-field-compass').sha256,'ca93707ffc4d7e96ddbf41540153c2bd85fb0b4e63351946048f6d0a366a2957');
console.log('PASS satnav-field-compass pinned preview; live shell, ordering and all other cartridges unchanged');
