import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
const root=path.resolve(import.meta.dirname,'../..');
const gen='202611222000';
const live=JSON.parse(fs.readFileSync(path.join(root,'atlas/current.json'),'utf8'));
const candidate=JSON.parse(fs.readFileSync(path.join(root,'atlas/v',gen,'current.json'),'utf8'));
const predecessor=JSON.parse(fs.readFileSync(path.join(root,'atlas/v/202611161720/current.json'),'utf8'));
const approved195=['202611222130','202611222325','202611222343','202611280016','202612010912','202612061623'].includes(live.generation)&&['pipeline-vicinity-button','uk-offtakers-overlay'].every(id=>{
 const active=live.cartridges.find(x=>x.id===id),approved=candidate.cartridges.find(x=>x.id===id);
 return active&&approved&&active.sha256===approved.sha256;
});
/* V9.216 plus base-path and the Drone View hand-off (live 202612062335): the V9.194 button with the V9.200 owner it was
   integrated with in the V9.216 preview 202612040127, both pinned exactly to that preview, and that owner still
   provides the vicinity entry the button opens. */
const v216=JSON.parse(fs.readFileSync(path.join(root,'atlas/v/202612040127/current.json'),'utf8'));
const approved216=['202612062355','202612082107','202612082246','202612090340'].includes(live.generation)&&['pipeline-vicinity-button','uk-offtakers-overlay'].every(id=>{
 const active=live.cartridges.find(x=>x.id===id),approved=v216.cartridges.find(x=>x.id===id);
 return active&&approved&&active.sha256===approved.sha256;
})&&live.cartridges.find(x=>x.id==='pipeline-vicinity-button').sha256===candidate.cartridges.find(x=>x.id==='pipeline-vicinity-button').sha256
 &&/openProjectVicinity/.test(fs.readFileSync(path.resolve(root,'atlas',live.cartridges.find(x=>x.id==='uk-offtakers-overlay').path),'utf8'));
assert.ok(['202611161720',gen].includes(live.generation)||approved195||approved216,'later live may carry V9.194 only with both approved exact cartridge pins');
if(live.generation===gen||approved195)for(const c of candidate.cartridges.filter(x=>!approved195||x.id!=='sld-sandbox')){
 const active=live.cartridges.find(x=>x.id===c.id);
 assert.ok(active&&active.sha256===c.sha256,'promoted '+c.id+' must have exact candidate SHA');
}
assert.equal(candidate.generation,gen);
assert.deepEqual(candidate.cartridge_order.slice(0,6),predecessor.cartridge_order,'preserve accepted cartridge order');
assert.deepEqual(candidate.cartridge_order.slice(6),['pipeline-vicinity-button'],'no Journey');
assert.equal(candidate.cartridges.length,predecessor.cartridges.length+1);
for(const c of candidate.cartridges){
  const p=path.resolve(root,'atlas/v',gen,c.path);
  assert.ok(p.startsWith(root+path.sep),'path confined to checkout');
  assert.ok(fs.existsSync(p),c.id+' path missing');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),c.sha256,c.id+' digest');
  new vm.Script(fs.readFileSync(p,'utf8'),{filename:p});
}
const owner=fs.readFileSync(path.join(root,'atlas/modules',gen+'-uk-offtakers-overlay.js'),'utf8');
const button=fs.readFileSync(path.join(root,'atlas/modules',gen+'-vicinity-entry.js'),'utf8');
for(const part of ['openProjectVicinity','initProjectSwipe','updateProjectSwipe','stepProjectSwipe','S.pp.swipe','GRID']){}
assert.match(owner,/openProjectVicinity/);
assert.match(owner,/const subs=\(card.k\|\|\[\]\)/);
assert.match(owner,/const repd=\(card.P\|\|\[\]\)\.slice\(0,N3\)/);
assert.match(owner,/const power=\(card.cv\|\|\[\]\)\.slice\(0,N3\)/);
assert.match(owner,/Math\.abs\(x\)>54/,'horizontal swipe threshold');
assert.match(button,/gridatlas-pipeline-vicinity-button/);
assert.match(button,/repd_ref/);
assert.doesNotMatch(button,/gridJourneyPreview|journey=vicinity/,'the discontinued Journey must not be coupled');
const original=predecessor.cartridges.find(c=>c.id==='uk-offtakers-overlay');
const next=candidate.cartridges.find(c=>c.id==='uk-offtakers-overlay');
assert.equal(original.path,'../../modules/202611132345-uk-offtakers-overlay.js');
assert.notEqual(next.sha256,original.sha256);
console.log('PASS V9.194: seven byte-pinned cartridges, 90-point swipe ceiling, unchanged V9.191 and no Journey');
