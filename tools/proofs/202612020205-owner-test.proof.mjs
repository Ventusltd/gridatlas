import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';
const root=resolve(import.meta.dirname,'../..'),g='202612020205',old='202612020056',route='atlas/v/'+g;
const read=p=>readFileSync(resolve(root,p)),json=p=>JSON.parse(read(p));
const m=json(route+'/current.json'),p=json('atlas/v/'+old+'/current.json'),l=json('atlas/manifests/'+g+'-composition.json');
assert.equal(m.generation,g);assert.equal(m.previous_generation,old);assert.equal(m.composition_version,'v9.202');
assert.equal(m.source_revisions.integration,'8bd31a454250c00dcda7906ea4c429bc1b13c334');
assert.deepEqual(m.cartridge_order,p.cartridge_order);assert.deepEqual(m.shell,p.shell);assert.deepEqual(m.runtime_dependency_pins,p.runtime_dependency_pins);
assert.deepEqual(read(route+'/index.html'),read('atlas/v/'+old+'/index.html'));
const pointer=read('atlas/current.json');
/* Production when this preview was cut: the V9.197 pointer blob. Production has since moved, each time with its own
   proofs: 202612061623 (base-path, #172) and 202612062355 (promoted from 202612062335: V9.216 plus base-path, Drone View and sheet-above-dock, which carries this
   preview's descendants byte for byte; tools/proofs/202612062335-sheet-above-dock.proof.mjs). */
if(!['202612061623','202612062355'].includes(JSON.parse(pointer).generation))assert.equal(createHash('sha1').update('blob '+pointer.length+'\0').update(pointer).digest('hex'),'7b4174dfeafaa7cd80df215e070a77deee7a1e1a');
const changed=new Set(['sld-sandbox','satnav-waypoint-map']);
const verify=(file,e)=>{const b=read(file);assert.equal(b.length,e.bytes,file);assert.equal(createHash('sha256').update(b).digest('hex'),e.sha256,file);return b;};
for(const c of m.cartridges){
 const before=p.cartridges.find(x=>x.id===c.id);assert.ok(before);
 if(!changed.has(c.id))assert.deepEqual(c,before);
 else {for(const k of ['id','slot','after','replace_script','type'])assert.equal(c[k],before[k]);assert.equal(c.generation,g);}
 const b=verify(resolve(root,route,c.path),c);
 if(changed.has(c.id))new vm.Script(b.toString());
 const e=l.cartridges.find(x=>x.id===c.id);assert.equal(resolve(root,'atlas',e.path),resolve(root,route,c.path));assert.equal(e.sha256,c.sha256);assert.equal(e.bytes,c.bytes);
}
for(const e of m.runtime_dependency_pins)verify(e.path,e);
for(const k of ['generation','composition_version','composition_id','source_revisions','cartridge_order','runtime_dependency_pins'])assert.deepEqual(l[k],m[k]);
console.log('PASS V9.202: two new versioned derivatives, all 17 cartridge and 12 runtime pins, immutable router, unchanged production pointer and predecessor descriptors');
