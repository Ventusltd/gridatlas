import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('atlas/v/202612020930'),j=JSON.parse(readFileSync(resolve(root,'current.json')));
assert.equal(j.generation,'202612020930');assert.equal(j.composition_version,'v9.203');
const byId=new Map(j.cartridges.map(c=>[c.id,c]));assert.equal(byId.size,j.cartridge_order.length);
const seen=new Set();
for(const id of j.cartridge_order){const c=byId.get(id);assert.ok(c);if(c.slot==='after-cartridge')assert.ok(seen.has(c.after));const b=readFileSync(resolve(root,c.path));assert.equal(b.length,c.bytes,id);assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,id);seen.add(id)}
for(const p of j.runtime_dependency_pins){const b=readFileSync(resolve(p.path));assert.equal(b.length,p.bytes,p.path);assert.equal(createHash('sha256').update(b).digest('hex'),p.sha256,p.path)}
assert.equal(JSON.parse(readFileSync('atlas/current.json')).composition_version,'v9.197');
console.log('PASS',seen.size,'cartridges and',j.runtime_dependency_pins.length,'runtime dependency pins; fallback unchanged');
