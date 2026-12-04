import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
// V9.222 exact composition proof over V9.221 (202612041230).
const gen='202612041435',base='atlas/v/'+gen,prior='atlas/v/202612041230';
const read=p=>readFileSync(p),json=p=>JSON.parse(read(p)),hash=b=>createHash('sha256').update(b).digest('hex');
const a=json(base+'/current.json'),b=json(prior+'/current.json'),m=json('atlas/manifests/'+gen+'-composition.json');
assert.equal(a.composition_version,'v9.222');assert.equal(a.generation,gen);assert.equal(a.previous_generation,b.generation);assert.equal(m.generation,gen);
assert.equal(m.acceptance,'UNVERIFIED');assert.equal(m.candidate_status,'DEVELOPMENT_ONLY');
assert.deepEqual(a.shell,b.shell);assert.deepEqual(a.cartridge_order,b.cartridge_order);assert.equal(a.cartridges.length,19);
assert.deepEqual(read(base+'/index.html'),read(prior+'/index.html'));
const changed=['satnav-waypoint-map','satnav-start-walk','satnav-field-survey','substation-intelligence'];
for(const c of a.cartridges){const raw=read(resolve(base,c.path)),d=m.cartridges.find(x=>x.id===c.id);
 assert.equal(hash(raw),c.sha256,c.id);assert.equal(raw.length,c.bytes,c.id);assert.equal(resolve(base,c.path),resolve('atlas',d.path));assert.equal(c.sha256,d.sha256);
 if(!changed.includes(c.id))assert.deepEqual(c,b.cartridges.find(x=>x.id===c.id),c.id);}
const src=(j,id)=>read(resolve(j===a?base:prior,j.cartridges.find(x=>x.id===id).path)).toString();
// Each successor differs from its predecessor only by the listed substitutions, each occurring exactly once.
const subst=(s,pairs)=>pairs.reduce((x,[f,t])=>{assert.equal(x.split(f).length-1,1,f);return x.replace(f,()=>t);},s);
assert.equal(src(a,'satnav-waypoint-map'),subst(src(b,'satnav-waypoint-map'),[["/* V9.221: R02 GPS watermark is wall-step aware", "/* V9.222: TD-1 timestamp-only rejections keep the valid fix (tools/satnav/gps/kuiper-v9222-admission.mjs); closed loop is authoritative here (isClosedLoop, satnav:loop). V9.221: R02 GPS watermark is wall-step aware"], ["  const fixOrder = createFixOrder();", "  const fixOrder = createFixOrder();\n  const { holdsFix } = await import(new URL('tools/satnav/gps/kuiper-v9222-admission.mjs', root));"], ["    snapshot = state.snapshot();\n    closed = false;", "    snapshot = state.snapshot();\n    // The closed-loop setting survives edits while the plan can still return to FROM.\n    const wasClosed = closed;\n    closed = closed && Boolean(roles.from) && snapshot.pins.length >= 3 && snapshot.pins.length < snapshot.maxPins;"], ["    refreshGuidance();\n    notify('pins', snapshot.pins);\n    render();\n  }", "    refreshGuidance();\n    notify('pins', snapshot.pins);\n    if (closed !== wasClosed) notify('loop', closed);\n    render();\n  }"], ["        } else {\n          setFix(null);\n          notice = quality === 'stale' ? 'GPS fix is stale' : 'Waiting for a fresh GPS fix';\n        }", "        } else if (holdsFix(next, quality, fieldState(fix).gpsState)) {\n          // TD-1: rejected for its timestamp alone. Fix, expiry and watermark are untouched.\n          notice = 'Ignored GPS reading with invalid time';\n        } else {\n          setFix(null);\n          notice = quality === 'stale' ? 'GPS fix is stale' : 'Waiting for a fresh GPS fix';\n        }"], ["      if (closed !== previous) {refreshGuidance();render();}", "      if (closed !== previous) {refreshGuidance();notify('loop', closed);render();}"], ["    isFollowing: () => followCamera,", "    isFollowing: () => followCamera,\n    isClosedLoop: () => closed,"]]));
assert.equal(src(a,'satnav-start-walk'),subst(src(b,'satnav-start-walk'),[["/* V9.221: direct walk and resume watermark", "/* V9.222: return-to-start read from the camera's authoritative setting (isClosedLoop, satnav:loop). V9.221: direct walk and resume watermark"], ["    const choose = () => panel.querySelector('[data-loop]')?.getAttribute('aria-pressed') === 'true';", "    const choose = () => api.isClosedLoop() === true;"], ["      if (choose()) panel.querySelector('[data-loop]').click();", "      if (choose()) api.setClosedLoop(false);"], ["    panel.addEventListener('click',event => {if (event.target.closest?.('[data-loop]')) syncPlan();});", "    panel.addEventListener('satnav:loop',() => syncPlan());"]]));
assert.equal(src(a,'satnav-field-survey'),subst(src(b,'satnav-field-survey'),[["/* Add a local field survey to the waypoint map's existing pins and GPS watch. */", "/* Add a local field survey to the waypoint map's existing pins and GPS watch. V9.222: the perimeter control mirrors the camera's authoritative closed loop. */"], ["      panel.addEventListener('satnav:watch', render);", "      panel.addEventListener('satnav:loop', () => {\n        const on = api.isClosedLoop();\n        if (!on && survey.perimeter) survey.reopen();\n        else if (on && !survey.perimeter) {\n          try { survey.close(api.getPins()); }\n          catch (error) { api.setClosedLoop(false); message.textContent = errors[error.message] ?? 'These pins cannot form a perimeter.'; }\n        }\n        render();\n        scheduleDraw();\n      });\n      panel.addEventListener('satnav:watch', render);"]]));
// UKPN successor (ChatGPT PR #160): identical to its predecessor outside the viewport retry block.
const ukA=src(a,'substation-intelligence'),ukB=src(b,'substation-intelligence');
const cut=s=>{const i=s.indexOf('    // G203 viewport path:'),j=s.indexOf('    async function hydrateLayer(layerId)',i);assert.ok(i>0&&j>i,'UKPN anchors');return [s.slice(0,i),s.slice(j)];};
assert.deepEqual(cut(ukA),cut(ukB));
assert.equal(hash(read('atlas/modules/g203-regional-native-viewport.js')),b.cartridges.find(x=>x.id==='substation-intelligence').sha256,'UKPN predecessor unchanged');
const added=['tools/satnav/gps/kuiper-v9222-admission.mjs'];
assert.deepEqual(a.runtime_dependency_pins.slice(0,b.runtime_dependency_pins.length),b.runtime_dependency_pins);
assert.deepEqual(a.runtime_dependency_pins.slice(b.runtime_dependency_pins.length).map(p=>p.path),added);
assert.deepEqual(m.runtime_dependency_pins,a.runtime_dependency_pins);
for(const p of a.runtime_dependency_pins){const raw=read(p.path);assert.equal(hash(raw),p.sha256,p.path);assert.equal(raw.length,p.bytes,p.path);}
// Every predecessor cartridge file is still present and byte-identical (immutability).
for(const c of b.cartridges)assert.equal(hash(read(resolve(prior,c.path))),c.sha256,'immutable '+c.id);
const prod=read('atlas/current.json');assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from('blob '+prod.length+'\0'),prod])).digest('hex'),'7b4174dfeafaa7cd80df215e070a77deee7a1e1a','production blob');assert.equal(json('atlas/current.json').composition_version,'v9.197');
console.log('V9.222 composition: 19 cartridges, four successors (three by exact substitution, UKPN by bounded block), one appended dependency pin ('+a.runtime_dependency_pins.length+'); V9.221 cartridges immutable; V9.197 production unchanged.');
