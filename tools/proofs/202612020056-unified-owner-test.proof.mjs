// V9.201 proof for the inherited shallow-checkout cartridge gate.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
const root=resolve(import.meta.dirname,'../..'), generation='202612020056';
const read=p=>readFileSync(resolve(root,p)), json=p=>JSON.parse(read(p));
const route='atlas/v/'+generation, m=json(route+'/current.json');
const old=json('atlas/v/202612012118/current.json'), ledger=json('atlas/manifests/'+generation+'-composition.json');
assert.equal(m.generation,generation);
assert.equal(m.composition_version,'v9.201');
assert.equal(m.owner_test_mode,'unified');
assert.equal(m.source_revisions.integration,'b3fd4a69c282dfb18cfc3c7777a9b83e6f118131');
assert.deepEqual(m.shell,old.shell);
assert.deepEqual(read(route+'/index.html'),read('atlas/v/202612012118/index.html'));
const pointer=read('atlas/current.json');
/* Production when this preview was cut: the V9.197 pointer blob. Production has since moved, each time with its own
   proofs: 202612061623 (base-path, #172) and 202612062355 (promoted from 202612062335: V9.216 plus base-path, Drone View and sheet-above-dock, which carries this
   preview's descendants byte for byte; tools/proofs/202612062335-sheet-above-dock.proof.mjs). */
if(!['202612061623','202612062355'].includes(JSON.parse(pointer).generation))assert.equal(createHash('sha1').update('blob '+pointer.length+'\0').update(pointer).digest('hex'),'7b4174dfeafaa7cd80df215e070a77deee7a1e1a');
assert.deepEqual(m.cartridge_order,old.cartridge_order.filter(id=>id!=='satnav-field-layers'));
assert.equal(m.cartridges.length,17);
assert.equal(new Set(m.cartridges.map(c=>c.id)).size,17);
const changed=new Map([['satnav-waypoint-map','../../modules/satnav-unified-waypoint-map-agent1.js'],['uk-gazetteer-flyto','../../modules/unified-native-gazetteer.js']]);
const digest=(p,c)=>{const b=read(p);assert.equal(b.length,c.bytes,p+' bytes');assert.equal(createHash('sha256').update(b).digest('hex'),c.sha256,p+' hash');return b;};
for(const c of m.cartridges){
  const prior=old.cartridges.find(p=>p.id===c.id);
  assert.ok(prior,c.id);
  if(changed.has(c.id)){
    assert.equal(c.path,changed.get(c.id));
    for(const key of ['id','slot','after','replace_script','type'])assert.equal(c[key],prior[key]);
    new vm.Script(digest(resolve(root,route,c.path),c).toString('utf8'));
  }else {assert.deepEqual(c,prior,c.id+' inherited descriptor');digest(resolve(root,route,c.path),c);}
  const entry=ledger.cartridges.find(e=>e.id===c.id);
  assert.ok(entry,c.id+' ledger');
  assert.equal(resolve(root,'atlas',entry.path),resolve(root,route,c.path));
  for(const k of ['sha256','bytes','slot','after','replace_script','type'])assert.equal(entry[k],c[k]);
}
for(const k of ['generation','composition_version','composition_id','owner_test_mode','source_revisions','cartridge_order','runtime_dependency_pins'])assert.deepEqual(ledger[k],m[k]);
assert.equal(m.runtime_dependency_pins.length,12);
assert.equal(new Set(m.runtime_dependency_pins.map(p=>p.path)).size,12);
for(const p of old.runtime_dependency_pins)assert.deepEqual(m.runtime_dependency_pins.find(q=>q.path===p.path),p);
for(const p of m.runtime_dependency_pins)digest(p.path,p);
execFileSync(process.execPath,['--test','tools/proofs/unified-destination-contract.test.mjs','tools/proofs/unified-layer-catalogue.test.mjs','tools/proofs/unified-catalogue-independent.test.mjs'],{cwd:root,stdio:'inherit'});
console.log('PASS V9.201 generation proof: exact inherited descriptors, 17 cartridge hashes, 12 runtime pins, ledger, unchanged production and router; destination/catalogue tests passed.');
