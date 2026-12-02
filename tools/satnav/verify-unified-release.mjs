// G201-07: additive independent release verification; no writes or network.
function verifyManifest(m, read, expected) {
  const need=(ok,msg)=>{if(!ok)throw Error(msg)};
  const hash=/^[a-f0-9]{64}$/;
  need(m.schema==='gridatlas.current.v2' && m.architecture==='IMMUTABLE_SHELL_PLUS_HASHED_CARTRIDGES','schema/architecture');
  need(m.generation===expected.generation,'generation mismatch');
  need(m.composition_version===expected.version,'version mismatch');
  if(expected.sourceSha){
    need(m.source_revisions?.integration===expected.sourceSha,'integration source revision mismatch');
    need(m.owner_test_mode==='unified','not a unified owner-test composition');
    need(m.composition_id===`${m.generation}-gridatlas-${m.composition_version}`,'composition identity mismatch');
  }
  need(Array.isArray(m.cartridges)&&Array.isArray(m.cartridge_order),'registry missing');
  const ids=m.cartridges.map(c=>c.id),order=m.cartridge_order;
  need(ids.length>0&&ids.every(id=>typeof id==='string'&&id.length>0),'invalid ID');
  need(new Set(ids).size===ids.length,'duplicate registry ID');
  need(new Set(order).size===order.length,'duplicate order ID');
  need(order.length===ids.length&&order.every(id=>ids.includes(id)),'registry/order mismatch');
  const seen=new Set(), replacements=new Set(),paths=new Set(), receipts=[];
  const check=(entry,kind)=>{
    need(typeof entry.path==='string'&&entry.path.length>0,kind+' path');
    need(hash.test(entry.sha256||''),kind+' hash declaration');
    need(Number.isSafeInteger(entry.bytes)&&entry.bytes>=0,kind+' byte declaration');
    const actual=read(entry.path,kind);
    need(actual.sha256===entry.sha256,kind+' SHA-256 mismatch');
    need(actual.bytes===entry.bytes,kind+' byte count mismatch');
    receipts.push({kind,path:entry.path,...actual});
  };
  for(const id of order){
    const c=m.cartridges.find(e=>e.id===id);
    need(c.type==='script',id+' type');
    if(c.slot==='replace-script'){
      need(typeof c.replace_script==='string'&&expected.shellScripts.includes(c.replace_script),id+' missing shell replacement');
      need(!replacements.has(c.replace_script),id+' duplicate replacement');
      replacements.add(c.replace_script);
    }else need(c.slot==='after-cartridge'&&seen.has(c.after),id+' invalid anchor');
    need(!paths.has(c.path),id+' duplicate cartridge path');
    paths.add(c.path);check(c,'cartridge:'+id);seen.add(id);
  }
  need(Array.isArray(m.runtime_dependency_pins),'runtime pins missing');
  const pinPaths=new Set();
  for(const pin of m.runtime_dependency_pins){
    need(!pinPaths.has(pin.path),'duplicate runtime pin');
    pinPaths.add(pin.path);check(pin,'runtime');
  }
  for(const pin of expected.requiredPins)need(pinPaths.has(pin),'missing inherited runtime pin '+pin);
  return receipts;
}

// Independent release gate. Run only from a complete Git checkout:
// node tools/satnav/verify-unified-release.mjs <generation> <source-commit>
// Source commit is the reviewed assembly input, not the self-referential packaging commit.
import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import {resolve,relative,dirname,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const root=realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
const baseline='a31234b180c991509e81621dc12d67c051ac6a59';
const predecessor='202612012118';
const [generation,sourceSha]=process.argv.slice(2);
if(!/^\d{12}$/.test(generation||'')||! /^[a-f0-9]{40}$/.test(sourceSha||''))throw Error('Usage: verify-unified-release.mjs <12-digit generation> <40-hex assembly source SHA>');
const digest=b=>({bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});
const git=(...args)=>execFileSync('git',args,{cwd:root,maxBuffer:32*1024*1024});
const blob=(rev,path)=>git('show',rev+':'+path);
const same=(a,b,label)=>{if(!a.equals(b))throw Error(label+' differs from pinned bytes')};
git('merge-base','--is-ancestor',baseline,sourceSha);
git('merge-base','--is-ancestor',sourceSha,'HEAD');
const route=resolve(root,'atlas/v',generation);
function local(base,path){
  if(typeof path!=='string'||!path||isAbsolute(path)||/[\\\\?#:%]/.test(path))throw Error('Unsafe local path '+path);
  const p=realpathSync(resolve(base,path)), rel=relative(root,p);
  if(rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('Path escapes repository '+path);
  return {p,rel:rel.split(sep).join('/')};
}
const manifest=JSON.parse(readFileSync(resolve(route,'current.json'),'utf8'));
const old=JSON.parse(blob(baseline,'atlas/v/'+predecessor+'/current.json'));
const shell=local(route,manifest.shell.index);
const historicalShell=local(resolve(root,'atlas/v',predecessor),old.shell.index);
if(shell.rel!==historicalShell.rel||manifest.shell.release_id!==old.shell.release_id)throw Error('Unexpected shell identity');
if(local(route,manifest.shell.base).p!==dirname(shell.p))throw Error('Shell base/index mismatch');
const shellBytes=readFileSync(shell.p);
same(shellBytes,blob(baseline,shell.rel),'immutable shell');
const router=readFileSync(resolve(route,'index.html'));
same(router,blob(baseline,'atlas/v/'+predecessor+'/index.html'),'versioned router');
same(readFileSync(resolve(root,'atlas/current.json')),blob(baseline,'atlas/current.json'),'production pointer');
const shellScripts=[...shellBytes.toString('utf8').matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m=>m[1].split('/').pop());
const receipts=verifyManifest(manifest,(path,kind)=>{
  const f=local(kind==='runtime'?root:route,path);
  const bytes=readFileSync(f.p);
  same(bytes,blob(sourceSha,f.rel),kind+' assembly source');
  return digest(bytes);
},{generation,version:'v9.201',sourceSha,shellScripts,requiredPins:old.runtime_dependency_pins.map(p=>p.path)});
const ledger=local(route,manifest.composition_manifest);
const record=JSON.parse(readFileSync(ledger.p,'utf8'));
for(const key of ['generation','composition_version','composition_id','owner_test_mode','source_revisions','cartridge_order','runtime_dependency_pins']){
  if(JSON.stringify(record[key])!==JSON.stringify(manifest[key]))throw Error('Composition ledger mismatch: '+key);
}
if(record.cartridges.length!==manifest.cartridges.length)throw Error('Ledger registry length');
for(const c of manifest.cartridges){
  const matches=record.cartridges.filter(e=>e.id===c.id);
  if(matches.length!==1)throw Error('Ledger identity '+c.id);
  const e=matches[0];
  if(e.sha256!==c.sha256||e.bytes!==c.bytes||e.slot!==c.slot||e.after!==c.after||e.replace_script!==c.replace_script||local(resolve(root,'atlas'),e.path).p!==local(route,c.path).p)throw Error('Ledger entry mismatch '+c.id);
}
console.log(JSON.stringify({status:'PASS',generation,sourceSha,head:git('rev-parse','HEAD').toString().trim(),shell:digest(shellBytes),router:digest(router),manifest:digest(readFileSync(resolve(route,'current.json'))),ledger:digest(readFileSync(ledger.p)),receipts},null,2));
