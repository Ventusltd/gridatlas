// Rebuild and verify each cut cartridge and its preview manifest.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildRegional} from './regional-interface.mjs';
import {buildSecondaryVicinity} from '../satnav/guidance/secondary-vicinity.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export function prove(g,id) {
  const m=JSON.parse(fs.readFileSync('atlas/manifests/'+g+'-composition.json','utf8'));
  const p=JSON.parse(fs.readFileSync('atlas/v/'+g+'/current.json','utf8'));
  const copy={...m};for(const k of ['parent_generation','version','cut_at_utc','note','acceptance','candidate_status'])delete copy[k];
  assert.deepEqual(p,JSON.parse(JSON.stringify(copy,null,1).replace(/": "(\.\/|\.\.\/)/g,'": "../../')));
  assert.equal(m.previous_generation,'202611222343');
  assert.equal(new Set(m.cartridge_order).size,m.cartridges.length);
  for(const c of m.cartridges){const b=fs.readFileSync('atlas/'+c.path.slice(2));assert.equal(sha(b),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);}
  for(const d of m.runtime_dependency_pins||[]){const b=fs.readFileSync(d.path);assert.equal(sha(b),d.sha256,d.path);assert.equal(b.length,d.bytes);}
  const entry=m.cartridges.find(c=>c.id===id);assert.equal(entry.generation,g);
  let expected;
  if(['substation-intelligence','ukpn-secondary-substations','ukpn-secondary-card'].includes(id)){const b=buildRegional();expected=b[{'substation-intelligence':'engine','ukpn-secondary-substations':'data','ukpn-secondary-card':'card'}[id]];}
  if(['uk-offtakers-overlay','vicinity-focus'].includes(id)){const b=buildSecondaryVicinity();expected=b[id==='uk-offtakers-overlay'?'engine':'focus'];}
  if(expected!==undefined)assert.equal(fs.readFileSync('atlas/'+entry.path.slice(2),'utf8'),expected);
  console.log('PASS '+g+' '+id+' exact source, manifest and cartridge hashes');
}
