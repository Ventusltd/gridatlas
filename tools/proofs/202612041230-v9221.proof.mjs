import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const gen='202612041230',base='atlas/v/'+gen,prior='atlas/v/202612041046';
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),hash=b=>createHash('sha256').update(b).digest('hex');
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
assert.equal(a.composition_version,'v9.221');assert.equal(a.generation,gen);assert.equal(a.previous_generation,b.generation);assert.equal(m.generation,gen);assert.equal(m.acceptance,'UNVERIFIED');
assert.deepEqual(a.shell,b.shell);assert.deepEqual(a.cartridge_order,b.cartridge_order);assert.equal(a.cartridges.length,19);assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
const changed=['satnav-field-compass','satnav-waypoint-map','satnav-start-walk'];
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);if(!changed.includes(c.id))assert.deepEqual(c,b.cartridges.find(x=>x.id===c.id),c.id);}
const src=(j,id)=>read(resolve(j===a?base:prior,j.cartridges.find(x=>x.id===id).path)).toString();
// Each successor cartridge differs from its V9.220 predecessor only by the listed substitutions.
const subst=(s,pairs)=>pairs.reduce((x,[f,t])=>{assert.equal(x.split(f).length-1,1,f);return x.replace(f,t);},s);
const compassB=src(b,'satnav-field-compass'),compassA=src(a,'satnav-field-compass');
assert.equal(compassA,subst(compassB,[
 ['/* ORIENT-17A (V9.219 same-domain event clock): compact view','/* ORIENT-17A (V9.221 monotonic compass time domain + R01 guidance boundary): compact view'],
 ['orient17a-v9212-navigation.mjs','orient17a-v9221-navigation.mjs'],['orient17a-v9212-heading.mjs','orient17a-v9221-heading.mjs'],['orient17a-v9219-event-clock.mjs','orient17a-v9221-event-clock.mjs'],
 ['const fix=api.getFix(),now=Date.now();','const fix=api.getFix(),now=Date.now(),age=raw?eventClock.now()-raw.timestampMs:Infinity,fresh=age>=0&&age<=3000;'],
 ["if(state==='active'&&raw&&raw.frame===screenAngle()&&now-raw.timestampMs<=3000&&!document.hidden){\n    trueHeading=reference.resolve(raw,fix,now);","// Compass age is measured monotonically; only the comparison instant is wall time.\n   if(state==='active'&&raw&&raw.frame===screenAngle()&&fresh&&!document.hidden){\n    trueHeading=reference.resolve({...raw,timestampMs:now-age},fix,now);"],
 ['if(raw&&(now-raw.timestampMs>3000||!fix||','if(raw&&(!fresh||!fix||'],['reading.textContent=raw&&now-raw.timestampMs<=3000?','reading.textContent=raw&&fresh?']]));
assert.equal(src(a,'satnav-waypoint-map'),subst(src(b,'satnav-waypoint-map'),[
 ['/* Unified GridAtlas/SatNav candidate.','/* V9.221: R02 GPS watermark is wall-step aware (tools/satnav/gps/kuiper-v9221-fix-order.mjs). Unified GridAtlas/SatNav candidate.'],
 ['tools/satnav/guidance/orient17a-v9212-ordered.mjs','tools/satnav/guidance/kuiper-v9221-ordered.mjs'],
 ["    import(new URL('atlas/modules/unified-destination-unlimited.mjs', root)),\n  ]);","    import(new URL('atlas/modules/unified-destination-unlimited.mjs', root)),\n  ]);\n  const { createFixOrder } = await import(new URL('tools/satnav/gps/kuiper-v9221-fix-order.mjs', root));\n  const fixOrder = createFixOrder();"],
 ['    lastFixMs = -Infinity;\n    pendingLocation = false;','    lastFixMs = -Infinity;\n    fixOrder.reset();\n    pendingLocation = false;'],
 ['        if (Number.isFinite(next.timestampMs) && next.timestampMs <= lastFixMs) return;','        // A backward wall-clock step is detected monotonically and clears the epoch watermark.\n        if (!fixOrder.admit(next.timestampMs)) return;'],
 ['          lastFixMs = next.timestampMs;','          lastFixMs = next.timestampMs;\n          fixOrder.commit(next.timestampMs);']]));
assert.equal(src(a,'satnav-start-walk'),subst(src(b,'satnav-start-walk'),[
 ['/* ORIENT-17.2 regional candidate,','/* V9.221: direct walk and resume watermark follow backward wall-clock steps. ORIENT-17.2 regional candidate,'],
 ['tools/satnav/walk/kuiper-r03-direct.mjs','tools/satnav/walk/kuiper-v9221-direct.mjs'],
 ['  ]);\n  let mounted = false;',"  ]);\n  const {createWallDomain} = await import(new URL('tools/satnav/gps/kuiper-v9221-wall-domain.mjs',root));\n  let mounted = false;"],
 ["let recoveryKey='', recoveryTimer=null, resumeAfter=-Infinity, routeDrawKey='';","let recoveryKey='', recoveryTimer=null, resumeAfter=-Infinity, routeDrawKey='';\n    const resumeDomain=createWallDomain();\n    // The resume watermark is epoch time; re-express it after a backward wall step.\n    const rebaseResume=()=>{const step=resumeDomain.shift();if(step&&Number.isFinite(resumeAfter))resumeAfter+=step;};"],
 ['    function render() {\n','    function render() {\n      rebaseResume();\n']]));
const added=['tools/satnav/orientation/orient17a-v9221-event-clock.mjs','tools/satnav/orientation/orient17a-v9221-navigation.mjs','tools/satnav/orientation/orient17a-v9221-heading.mjs','tools/satnav/gps/kuiper-v9221-fix-order.mjs','tools/satnav/gps/kuiper-v9221-wall-domain.mjs','tools/satnav/guidance/kuiper-v9221-ordered.mjs','tools/satnav/walk/kuiper-v9221-direct.mjs'];
assert.deepEqual(a.runtime_dependency_pins.slice(0,b.runtime_dependency_pins.length),b.runtime_dependency_pins);
assert.deepEqual(a.runtime_dependency_pins.slice(b.runtime_dependency_pins.length).map(p=>p.path),added);
assert.deepEqual(m.runtime_dependency_pins,a.runtime_dependency_pins);
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
assert.equal(json('atlas/current.json').composition_version,'v9.197');
console.log('V9.221 composition: 19 cartridges, three successor cartridges by exact substitution, seven appended dependency pins ('+a.runtime_dependency_pins.length+'); V9.197 production unchanged.');
