import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
// V9.224 (PILOTNAV) exact composition proof over V9.223 (202612041613). Development only.
const gen='202612060150',base='atlas/v/'+gen,prior='atlas/v/202612041613';
const APPEND=["pilotnav-flight", "pilotnav-basemap", "pilotnav-screening", "pilotnav-substations", "pilotnav-view"], NEWPINS=["tools/pilotnav/camera-lease.mjs", "tools/pilotnav/flight-model.mjs", "tools/pilotnav/anywhere.mjs", "tools/satnav/place.mjs", "tools/pilotnav/vendor/globalgrid2050-9a12d0e/bng.mjs", "tools/pilotnav/nav-bridge.mjs", "tools/pilotnav/substation-finder.mjs", "tools/pilotnav/screening.mjs", "tools/pilotnav/vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/lightning-click-context.js", "tools/pilotnav/vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/v9-geodesy.js", "tools/pilotnav/vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/engine/v9-nearest-search.js", "tools/pilotnav/vendor/ventus-grid-engine/69b4e88c8464f0310bd67e47ec83ee8afa9e1921/deeplink/contract.js", "tools/pilotnav/vendor/pipelinenews-ce0a1a1/202609040044-atlas-pointer-deep-link.mjs"];
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),hash=b=>createHash('sha256').update(b).digest('hex');
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
assert.equal(a.composition_version,'v9.224');assert.equal(a.generation,gen);assert.equal(a.previous_generation,b.generation);
assert.equal(m.version,'v9.224');assert.equal(m.acceptance,'UNVERIFIED');assert.equal(m.candidate_status,'DEVELOPMENT_ONLY');
assert.deepEqual(a.shell,b.shell);assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
// Order: V9.223's 19 cartridges unchanged in place, then the appended PILOTNAV cartridges in contract order.
assert.deepEqual(a.cartridge_order,[...b.cartridge_order,...APPEND]);assert.equal(a.cartridges.length,b.cartridges.length+APPEND.length);
// Pins: V9.223's 62 unchanged and first, then the new runtime pins.
assert.deepEqual(a.runtime_dependency_pins.slice(0,b.runtime_dependency_pins.length),b.runtime_dependency_pins);
assert.deepEqual(a.runtime_dependency_pins.slice(b.runtime_dependency_pins.length).map(p=>p.path),NEWPINS);
assert.deepEqual(m.runtime_dependency_pins,a.runtime_dependency_pins);
const changed=['satnav-field-survey'];
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);
 assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);
 const old=b.cartridges.find(x=>x.id===c.id);
 if(APPEND.includes(c.id)){assert.equal(old,undefined,c.id);assert.equal(c.generation,gen);assert.ok(Array.isArray(c.ported_from)&&c.ported_from.length,c.id+' ported_from');assert.ok(raw.toString().startsWith('/* SPDX-License-Identifier: Apache-2.0'),c.id+' SPDX');assert.ok(raw.length<=500*1024,c.id+' size');}
 else if(!changed.includes(c.id))assert.deepEqual(c,old,c.id);}
// #165: the survey successor is V9.223's file plus exactly these substitutions.
const src=(j,id)=>read(resolve(j===a?base:prior,j.cartridges.find(x=>x.id===id).path)).toString();
const subst=(s,pairs)=>pairs.reduce((x,[f,t])=>{assert.equal(x.split(f).length-1,1,f);return x.replace(f,()=>t);},s);
assert.equal(src(a,'satnav-field-survey'),subst(src(b,'satnav-field-survey'),[
 ["V9.223: the survey never changes the setting itself; the perimeter follows it. */","V9.223: the survey never changes the setting itself; the perimeter follows it. V9.224: a stale \"Return to start on\" message is cleared whenever the loop is off, however it was turned off (gridatlas #165). */"],
 ["        } else if (survey.perimeter) survey.reopen();","        } else {\n          if (survey.perimeter) survey.reopen();\n          if (message.textContent.startsWith('Return to start on')) message.textContent = '';\n        }"]]));
for(const c of b.cartridges)assert.equal(hash(read(resolve(prior,c.path))),c.sha256,'immutable '+c.id);
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
const prod=read('atlas/current.json');assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from('blob '+prod.length+'\0'),prod])).digest('hex'),'7b4174dfeafaa7cd80df215e070a77deee7a1e1a','production blob');
console.log('V9.224 composition: '+a.cartridges.length+' cartridges = V9.223 19 + '+APPEND.length+' appended ('+APPEND.join(', ')+'); one successor by exact substitution (field survey, #165); pins '+b.runtime_dependency_pins.length+' unchanged + '+NEWPINS.length+' new; V9.223 immutable; V9.197 production unchanged.');
