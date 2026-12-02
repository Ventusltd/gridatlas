// G203-04: actual cartridge source executed in a small mocked browser; real browser acceptance separate.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source = readFileSync(new URL('../../atlas/modules/20261202-g203-04-satnav-walk-saved-plan.js', import.meta.url), 'utf8');
// This file lives at tools/satnav; resolve from that directory, not cwd.
function fixture(path, secure = true) {
  const controls = [{disabled:false}, {disabled:false,before(el){controls.push(el);}}];
  const status={textContent:''}, notices=[], events=new Map(), storage=new Map();
  const area={querySelectorAll:()=>controls,querySelector:()=>status,set innerHTML(value){}};
  let pins=[{coordinate:[0,51]},{coordinate:[0.001,51]}], restores=0, observerCount=0, workerCalls=0;
  const scope=new URL('./','https://example.test'+path);
  const survey={getPins:()=>pins,maths:{distanceKm:()=>0.07,initialBearingDeg:()=>90},replacePlan(at){restores++;pins=at.map(coordinate=>({coordinate}));}};
  const document={
    getElementById:id=>id==='satnav-field-tools'?{append:el=>notices.push(el)}:{satnavSurvey:survey},
    addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:name=>events.delete(name),
    createElement(tag){
      if(tag==='details') return area;
      if(tag==='template') return {set innerHTML(value){this.content={querySelector:()=>({textContent:value.match(/<script type="application\/json" id="saved-plan">([\s\S]*?)<\/script>/)[1]})};}};
      return {setAttribute(){},textContent:'',disabled:false};
    }
  };
  const cache={put:async(key,value)=>storage.set(String(key),value),delete:async key=>storage.delete(String(key))};
  const caches={open:async()=>cache,match:async key=>storage.get(String(key))?.clone()};
  const navigator={serviceWorker:{getRegistration:async()=>undefined,register:async(url,opts)=>{
    workerCalls++;assert.equal(url.href,new URL('../satnav-offline-plan-202611281315-worker.js',scope).href);assert.equal(opts.scope,scope.pathname);
    return {active:{state:'activated'}};
  }}};
  runInNewContext(source,{URL,Response,document,location:{href:scope.href},navigator,window:{isSecureContext:secure,caches},caches,
    MutationObserver:class{observe(){observerCount++;}},console:{error(){}}});
  return {controls,status,notices,area,storage,scope,events,stats:()=>({restores,observerCount,workerCalls})};
}
test('numbered and legacy immutable entry mount; invalid scope refuses',()=>{
  for(const path of ['/gridatlas/atlas/v/202612020056/','/gridatlas/atlas/v/202612020205/','/gridatlas/atlas/v/202612020901/','/gridatlas/atlas/v/satnav-test/']){
    const f=fixture(path);assert.equal(f.notices[0],f.area);assert.equal(f.controls.length,3);assert.equal(f.stats().observerCount,1);assert.equal(f.events.has('satnav:ready'),false);
  }
  for(const path of ['/gridatlas/atlas/','/gridatlas/atlas/v/not-version/','/gridatlas/atlas/v/20261202020/']){
    const f=fixture(path);assert.notEqual(f.notices[0],f.area);assert.equal(f.stats().observerCount,0);
  }
});
test('explicit save, restore and forget use this release key and never auto-restore',async()=>{
  const f=fixture('/gridatlas/atlas/v/202612020901/');
  assert.equal(f.stats().restores,0);assert.equal(f.stats().workerCalls,0);
  const [save,forget,restore]=f.controls;
  await save.onclick();assert.equal(f.stats().workerCalls,1);assert.equal(f.storage.size,1);
  assert.ok(f.storage.has(new URL('__saved-field-plan__',f.scope).href));
  await restore.onclick();assert.equal(f.stats().restores,1);assert.match(f.status.textContent,/Saved plan loaded/);
  await forget.onclick();assert.equal(f.storage.size,0);
  await restore.onclick();assert.match(f.status.textContent,/No saved plan/);assert.equal(f.stats().restores,1);
});
test('insecure context degrades without worker or restoration',()=>{
  const f=fixture('/gridatlas/atlas/v/202612020901/',false);
  assert.ok(f.controls.every(c=>c.disabled));assert.equal(f.stats().workerCalls,0);assert.equal(f.stats().restores,0);
});
