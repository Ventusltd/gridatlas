// SPDX-License-Identifier: Apache-2.0
// Disposable combined candidate. Run regional-preview.mjs first in a checkout
// containing both PRs. Does not publish or mutate the immutable releases.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildSecondaryVicinity} from './secondary-vicinity.mjs';

const regional='atlas/v/regional-interface-ci';
const route='atlas/v/satnav-convergence-ci';
const historical='atlas/v/satnav-road-to-field-202611281725';
const live=fs.readFileSync('atlas/current.json');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const readManifest=dir=>JSON.parse(fs.readFileSync(dir+'/current.json','utf8'));
const candidate=readManifest(regional), walking=readManifest(historical);
assert.equal(candidate.composition_version,'regional-interface-ci','corrected regional candidate required');
assert.equal(walking.generation,'202611281725','unexpected SatNav predecessor');
assert.ok(candidate.cartridge_order.includes('ukpn-secondary-card'));
assert.ok(!fs.existsSync(route),'refusing to overwrite an existing preview');
const generation=new Date().toISOString().replace(/[-:T]/g,'').slice(0,12);
const built=buildSecondaryVicinity();
fs.mkdirSync(route);
try {
  fs.copyFileSync(regional+'/index.html',route+'/index.html',fs.constants.COPYFILE_EXCL);
  function pin(entry,filename,bytes) {
    fs.writeFileSync(route+'/'+filename,bytes,{flag:'wx'});
    const next={...entry,path:'./'+filename,generation,sha256:sha(bytes),bytes:bytes.length};
    for(const k of ['assembled_from','contract','proof','byte_budget'])delete next[k];
    return next;
  }
  function verify(dir,entry) {
    const bytes=fs.readFileSync(path.resolve(dir,entry.path));
    assert.equal(sha(bytes),entry.sha256,entry.id+' predecessor hash mismatch');
    return bytes;
  }
  const expectedReplacements=new Set(['uk-offtakers-overlay','vicinity-focus']);
  candidate.cartridges=candidate.cartridges.map(entry=>{
    const bytes=verify(regional,entry);
    if(entry.id==='uk-offtakers-overlay') {
      expectedReplacements.delete(entry.id);
      return pin(entry,'secondary-vicinity-engine.js',Buffer.from(built.engine));
    }
    if(entry.id==='vicinity-focus') {
      expectedReplacements.delete(entry.id);
      return pin(entry,'secondary-vicinity-focus.js',Buffer.from(built.focus));
    }
    if(entry.path.startsWith('./'))return pin(entry,path.basename(entry.path),bytes);
    return entry;
  });
  assert.equal(expectedReplacements.size,0);
  const ids=walking.cartridge_order.filter(id=>id.startsWith('satnav-'));
  assert.equal(ids.length,7);
  let after='ukpn-secondary-card';
  for(const id of ids) {
    const original=walking.cartridges.find(c=>c.id===id);
    assert.ok(original && !candidate.cartridge_order.includes(id));
    verify(historical,original);
    let entry={...original,after};
    if(id==='satnav-waypoint-map'||id==='satnav-start-walk'){
      const name=id==='satnav-waypoint-map'?'waypoint-map':'gate-walk';
      entry=pin(entry,'satnav-'+name+'.js',fs.readFileSync('atlas/modules/satnav-convergence-2km-'+name+'.js'));
    }
    candidate.cartridges.push(entry);
    candidate.cartridge_order.push(id);
    after=id;
  }
  candidate.previous_generation=candidate.generation;
  candidate.generation=generation;
  candidate.composition_id=generation+'-satnav-convergence-ci';
  candidate.composition_version='satnav-convergence-ci';
  delete candidate.composition_manifest;
  assert.equal(new Set(candidate.cartridge_order).size,candidate.cartridge_order.length);
  assert.equal(candidate.cartridges.length,candidate.cartridge_order.length);
  for(const entry of candidate.cartridges)verify(route,entry);
  fs.writeFileSync(route+'/current.json',JSON.stringify(candidate,null,1)+'\n',{flag:'wx'});
  assert.deepEqual(fs.readFileSync('atlas/current.json'),live);
  console.log('SATNAV CONVERGENCE CI '+JSON.stringify({route,generation,productionUnchanged:true,
    cartridges:candidate.cartridges.map(({id,sha256,after})=>({id,sha256,after}))}));
} catch(error) {
  fs.rmSync(route,{recursive:true,force:true});
  throw error;
}
