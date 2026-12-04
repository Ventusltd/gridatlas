import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve,dirname,relative} from 'node:path';
const gen='202612040240',base='atlas/v/'+gen,old='atlas/v/202612040127',read=p=>readFileSync(p),j=JSON.parse(read(base+'/current.json')),prev=JSON.parse(read(old+'/current.json')),m=JSON.parse(read('atlas/manifests/'+gen+'-composition.json'));
assert.equal(j.composition_version,'v9.217');assert.equal(j.generation,gen);
assert.deepEqual(j.cartridge_order,prev.cartridge_order);assert.deepEqual(read(base+'/index.html'),read(old+'/index.html'));
assert.deepEqual(j.shell,prev.shell);
for(const c of j.cartridges){const b=read(resolve(base,c.path));assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);const d=m.cartridges.find(x=>x.id===c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(!['satnav-field-compass'].includes(c.id))assert.deepEqual(c,prev.cartridges.find(x=>x.id===c.id));}
for(const c of j.runtime_dependency_pins){const b=read(c.path);assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,c.path);assert.equal(b.length,c.bytes,c.path);}
assert.deepEqual(j.runtime_dependency_pins,prev.runtime_dependency_pins);
const {regionalConfig}=await import('../satnav/regional/regional-config.mjs');assert.equal(regionalConfig.endpoint,null);assert.equal(regionalConfig.graphRevision,null);
console.log('ORIENT17A V9.217 composition and pinned dependencies PASS (not functional acceptance)');

// Scope: literal relative imports from the seven known omitted roots only.
// Computed imports, workers, shell and data assets require a separate full closure audit.
const roots=["atlas/modules/unified-destination-contract.mjs","tools/satnav/orientation/heading.mjs","tools/satnav/survey/model.mjs","tools/satnav/interchange/layout-import.mjs","tools/satnav/walk/gate/jobs/controls.mjs","tools/satnav/walk/gate/jobs/plan.mjs","tools/satnav/walk/council/council-router.mjs"];
const listed=new Set(j.runtime_dependency_pins.map(p=>p.path));
const visited=new Set();
function inspect(path){if(visited.has(path))return;visited.add(path);assert.ok(listed.has(path),'Unpinned literal module: '+path);const code=read(path).toString('utf8');for(const match of code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"](\.[^'"]+)['"]/g)){inspect(relative(process.cwd(),resolve(dirname(path),match[1])).split('\\\\').join('/'));}}
for(const path of roots)inspect(path);
assert.equal(j.runtime_dependency_pins.length,53);
console.log('Seven-root literal static dependency closure verified:',visited.size,'modules; dynamic closure not claimed');

const compass=j.cartridges.find(c=>c.id==='satnav-field-compass');
const source=read(resolve(base,compass.path)).toString('utf8');
assert.ok(source.includes("arrow.toggleAttribute('hidden',arrowHidden)"));
assert.ok(!source.includes('arrow.hidden='));
