import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const gen='202612041045',base='atlas/v/'+gen,prior='atlas/v/202612040409';
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p));
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
const hash=x=>createHash('sha256').update(x).digest('hex');
assert.equal(a.composition_version,'v9.219');assert.equal(a.generation,gen);assert.equal(a.previous_generation,b.generation);assert.equal(m.generation,gen);assert.equal(m.acceptance,'UNVERIFIED');
assert.deepEqual(a.shell,b.shell);assert.deepEqual(a.cartridge_order,b.cartridge_order);assert.equal(a.cartridges.length,19);assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(c.id!=='satnav-field-compass')assert.deepEqual(c,b.cartridges.find(x=>x.id===c.id));}
// The only runtime change: the compass cartridge differs from V9.218 solely in its event-clock import.
const compass=id=>read(resolve(id===a?base:prior,id.cartridges.find(x=>x.id==='satnav-field-compass').path)).toString();
const swap=compass(b).replace('orient17a-v9214-event-clock.mjs','orient17a-v9219-event-clock.mjs').replace('/* ORIENT-17A: compact view','/* ORIENT-17A (V9.219 same-domain event clock): compact view');
assert.equal(compass(a),swap);
assert.equal(a.runtime_dependency_pins.length,b.runtime_dependency_pins.length);
const changedPins=a.runtime_dependency_pins.filter(p=>!b.runtime_dependency_pins.some(q=>q.path===p.path&&q.sha256===p.sha256));
assert.deepEqual(changedPins.map(p=>p.path),['tools/satnav/orientation/orient17a-v9219-event-clock.mjs']);
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
assert.equal(json('atlas/current.json').composition_version,'v9.197');
console.log('CIA-001 V9.219 composition: 19 cartridges, 53 dependency pins, one compass event-clock substitution over V9.218; production pointer V9.197.');
