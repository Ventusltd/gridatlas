import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';

const root=resolve(import.meta.dirname,'../..'),g='202612020930',old='202612020205',route='atlas/v/'+g;
const read=p=>readFileSync(resolve(root,p)),json=p=>JSON.parse(read(p));
const m=json(route+'/current.json'),p=json('atlas/v/'+old+'/current.json'),l=json('atlas/manifests/'+g+'-composition.json');
const hash=b=>createHash('sha256').update(b).digest('hex');
const verify=(file,e)=>{const b=read(file);assert.equal(b.length,e.bytes,file);assert.equal(hash(b),e.sha256,file);return b;};
assert.equal(m.generation,g);assert.equal(m.previous_generation,old);assert.equal(m.composition_version,'v9.203');
assert.equal(m.loader,'v2');assert.equal(m.cartridges.length,19);assert.equal(m.runtime_dependency_pins.length,12);
assert.deepEqual(m.cartridge_order,[...p.cartridge_order,'g203-compact-dock','g203-compact-panel']);
assert.deepEqual(m.shell,p.shell);assert.deepEqual(m.last_known_green,p.last_known_green);
assert.deepEqual(m.runtime_dependency_pins,p.runtime_dependency_pins);
assert.deepEqual(read(route+'/index.html'),read('atlas/v/'+old+'/index.html'));
const pointer=read('atlas/current.json');
/* Production when this preview was cut: the V9.197 pointer blob. Production has since moved, each time with its own
   proofs: 202612061623 (base-path, #172) and 202612062355 (promoted from 202612062335: V9.216 plus base-path, Drone View and sheet-above-dock, which carries this
   preview's descendants byte for byte; tools/proofs/202612062335-sheet-above-dock.proof.mjs). */
if(!['202612061623','202612062355'].includes(JSON.parse(pointer).generation))assert.equal(createHash('sha1').update('blob '+pointer.length+'\0').update(pointer).digest('hex'),'7b4174dfeafaa7cd80df215e070a77deee7a1e1a');
const normalized=(x,base)=>{const y=structuredClone(x);for(const k of ['path','contract'])if(y[k])y[k]=resolve(root,base,y[k]);return y;};
const normalizedShell=(x,base)=>({...x,index:resolve(root,base,x.index),base:resolve(root,base,x.base)});
assert.deepEqual(normalizedShell(m.shell,route),normalizedShell(l.shell,'atlas'));
assert.equal(resolve(root,route,m.composition_manifest),resolve(root,'atlas',l.composition_manifest));
const normalizedProvenance=(x,base)=>{const y=structuredClone(x);y.compute_observer.file=resolve(root,base,y.compute_observer.file);return y;};
assert.deepEqual(normalizedProvenance(m.provenance,route),normalizedProvenance(l.provenance,'atlas'));
for(const k of Object.keys(m)){if(!['shell','cartridges','composition_manifest','provenance'].includes(k))assert.deepEqual(m[k],l[k],k);}
assert.equal(l.cartridges.length,m.cartridges.length);
const changed=new Set(['substation-intelligence','vicinity-controls-rescue','ukpn-secondary-substations','satnav-waypoint-map','satnav-offline-plan']);
const added=new Set(['g203-compact-dock','g203-compact-panel']);
const byId=new Map(m.cartridges.map(c=>[c.id,c]));assert.equal(byId.size,m.cartridges.length);
const seen=new Set(),runtimePaths=new Set();
for(const id of m.cartridge_order){
 const c=byId.get(id);assert.ok(c,id);assert.ok(!seen.has(id),id);
 const e=l.cartridges.find(x=>x.id===id);assert.ok(e,id);assert.deepEqual(normalized(c,route),normalized(e,'atlas'),id);
 const before=p.cartridges.find(x=>x.id===id);
 if(added.has(id)){assert.equal(before,undefined);assert.equal(c.generation,g);}
 else if(changed.has(id)){assert.ok(before,id);for(const k of ['id','slot','after','replace_script','type'])assert.equal(c[k],before[k],id);assert.equal(c.generation,g);}
 else assert.deepEqual(c,before,id);
 if(c.slot==='after-cartridge')assert.ok(seen.has(c.after),id);
 const bytes=verify(resolve(root,route,c.path),c);
 if(changed.has(id)||added.has(id))new vm.Script(bytes.toString(),{filename:c.path});
 seen.add(id);
}
assert.equal(seen.size,19);
for(const e of m.runtime_dependency_pins){assert.ok(!runtimePaths.has(e.path),e.path);runtimePaths.add(e.path);verify(e.path,e);}
console.log('PASS V9.203: 19 ordered cartridges, 12 runtime pins, full normalized registry parity, unchanged immutable router and production fallback');
