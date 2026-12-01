// Build a disposable, hashed browser candidate using the existing immutable v2 loader.
// No production or historical files are written. Not a release or promotion.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRegional} from './regional-interface.mjs';
const route='atlas/v/regional-interface-ci';
const predecessor='atlas/v/202612010912';
assert.ok(!fs.existsSync(route),'refusing to overwrite candidate');
const current=JSON.parse(fs.readFileSync(predecessor+'/current.json','utf8'));
assert.equal(current.composition_version,'v9.198');
const liveBefore=fs.readFileSync('atlas/current.json');
const generation=new Date().toISOString().replace(/[-:T]/g,'').slice(0,12);
const built=buildRegional();
fs.mkdirSync(route);
try {
  fs.copyFileSync(predecessor+'/index.html',route+'/index.html',fs.constants.COPYFILE_EXCL);
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const pin=(entry,filename,source)=>{
    const bytes=Buffer.from(source,'utf8');
    fs.writeFileSync(route+'/'+filename,bytes,{flag:'wx'});
    const next={...entry,path:'./'+filename,sha256:sha(bytes),bytes:bytes.length,generation};
    // Do not misrepresent the predecessor's parts ledger or proof as current.
    for(const key of ['assembled_from','contract','proof','byte_budget'])delete next[key];
    return next;
  };
  const native=current.cartridges.find(c=>c.id==='substation-intelligence');
  const secondary=current.cartridges.find(c=>c.id==='ukpn-secondary-substations');
  assert.ok(native && secondary && !current.cartridge_order.includes('ukpn-secondary-card'));
  current.cartridges=current.cartridges.map(c=>c===native?pin(c,'engine.js',built.engine):c===secondary?pin(c,'data.js',built.data):c);
  current.cartridges.push(pin({id:'ukpn-secondary-card',type:'script',slot:'after-cartridge',after:secondary.id},'card.js',built.card));
  current.cartridge_order.push('ukpn-secondary-card');
  current.previous_generation=current.generation;
  current.generation=generation;
  current.composition_id=generation+'-regional-interface-ci';
  current.composition_version='regional-interface-ci';
  delete current.composition_manifest;
  for(const c of current.cartridges){
    assert.equal(sha(fs.readFileSync(path.resolve(route,c.path))),c.sha256,c.id);
  }
  fs.writeFileSync(route+'/current.json',JSON.stringify(current,null,1)+'\n',{flag:'wx'});
  assert.deepEqual(fs.readFileSync('atlas/current.json'),liveBefore);
  console.log('REGIONAL CI COMPOSITION '+JSON.stringify({generation,route,components:current.cartridges.map(({id,sha256,bytes})=>({id,sha256,bytes})),productionUnchanged:true}));
} catch(error){fs.rmSync(route,{recursive:true,force:true});throw error;}
