import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export function auditRelease({baseline,candidate,publication,read,expectedVersion,expectedGeneration}) {
  const checks=[], failures=[];
  function check(name,condition){checks.push({name,pass:!!condition});if(!condition)failures.push(name);}
  function get(ref,path){try{return read(ref,path)}catch{return null}}
  function json(blob){try{return JSON.parse(blob.text)}catch{return null}}
  function pathAt(base,path){
    if(typeof path!=="string"||!path||/[\\:%?#\x00-\x1f]/.test(path)||path.startsWith("/"))throw Error("unsafe path");
    const parts=base?base.split("/"):[];
    for(const p of path.split("/")){if(p==="."||p==="")continue;if(p===".."){if(!parts.length)throw Error("path escapes repository");parts.pop()}else parts.push(p)}
    if(!parts.length)throw Error("empty path");
    return parts.join("/");
  }
  function same(a,b){return !!a&&!!b&&a.hash===b.hash&&a.bytes===b.bytes;}
  function verifyFile(ref,base,entry,label){
    let path;
    try{path=pathAt(base,entry.path)}catch{check(label+": safe path",false);return}
    const file=get(ref,path);
    check(label+": hash and bytes",!!file&&/^[a-f0-9]{64}$/.test(entry.sha256)&&Number.isSafeInteger(entry.bytes)&&entry.bytes>=0&&file.hash===entry.sha256&&file.bytes===entry.bytes);
  }
  function verifyRegistry(ref,base,j,label){
    const entries=j?.cartridges, order=j?.cartridge_order;
    if(!Array.isArray(entries)||!Array.isArray(order)){check(label+": registry arrays",false);return}
    const ids=entries.map(x=>x?.id);
    check(label+": bijective cartridge order",ids.length===order.length&&new Set(ids).size===ids.length&&new Set(order).size===order.length&&ids.every(x=>typeof x==="string"&&order.includes(x)));
    const seen=new Set(),slots=new Set();
    for(const id of order){
      const entry=entries.find(x=>x?.id===id);
      if(!entry){check(label+": entry "+id,false);continue}
      const valid=entry.type==="script"&&((entry.slot==="replace-script"&&typeof entry.replace_script==="string"&&!!entry.replace_script&&!slots.has(entry.replace_script))||(entry.slot==="after-cartridge"&&seen.has(entry.after)));
      check(label+": slot "+id,valid);
      if(entry.slot==="replace-script")slots.add(entry.replace_script);
      seen.add(id);
      verifyFile(ref,base,entry,label+": cartridge "+id);
    }
  }
  function normalizedRegistry(j,base){
    return j.cartridge_order.map(id=>{const c=j.cartridges.find(x=>x.id===id);return [id,pathAt(base,c.path),c.sha256,c.bytes,c.slot,c.replace_script??null,c.after??null]});
  }
  const oldBlob=get(baseline,"atlas/current.json"),liveBlob=get(publication,"atlas/current.json");
  const old=json(oldBlob),live=json(liveBlob);
  check("Protected production baseline identity",old?.composition_version==="v9.197"&&old?.generation==="202611222343");
  check("Production pointer unchanged",same(oldBlob,liveBlob)&&live?.composition_version==="v9.197");
  const oldGen="202611222343",rollbackBase="atlas/v/"+oldGen;
  const rollbackBlob=get(baseline,rollbackBase+"/current.json"),rollbackLive=get(publication,rollbackBase+"/current.json");
  const rollback=json(rollbackLive);
  check("Immutable rollback pointer preserved",same(rollbackBlob,rollbackLive)&&rollback?.generation===oldGen&&rollback?.composition_version==="v9.197");
  check("Rollback loader preserved",same(get(baseline,rollbackBase+"/index.html"),get(publication,rollbackBase+"/index.html")));
  try{
    check("Rollback resolves same registry as production",JSON.stringify(normalizedRegistry(old,"atlas"))===JSON.stringify(normalizedRegistry(rollback,rollbackBase)));
    const oldShell=pathAt("atlas",old.shell.index),rollbackShell=pathAt(rollbackBase,rollback.shell.index);
    check("Rollback shell preserved",oldShell===rollbackShell&&same(get(baseline,oldShell),get(publication,rollbackShell)));
  }catch{check("Rollback registry/shell resolution",false)}
  verifyRegistry(publication,rollbackBase,rollback,"Rollback");
  if(typeof expectedGeneration!=="string"||!/^\d{12}$/.test(expectedGeneration)){check("Candidate generation syntax",false);return {checks,failures,staticPass:false,publicationReady:false,promotionAuthorised:false};}
  const base="atlas/v/"+expectedGeneration, manifestPath="atlas/manifests/"+expectedGeneration+"-composition.json";
  const ptr=get(candidate,base+"/current.json"),manifestBlob=get(candidate,manifestPath),j=json(ptr),m=json(manifestBlob);
  check("Candidate identity",j?.composition_version===expectedVersion&&j?.generation===expectedGeneration&&j?.schema==="gridatlas.current.v2"&&j?.architecture==="IMMUTABLE_SHELL_PLUS_HASHED_CARTRIDGES");
  check("Candidate manifest identity",m?.generation===expectedGeneration&&m?.composition_version===expectedVersion);
  try{
    check("Manifest and numbered registry agree",JSON.stringify(normalizedRegistry(j,base))===JSON.stringify(normalizedRegistry(m,"atlas")));
    const shell=pathAt(base,j.shell.index);
    check("Candidate immutable shell equals protected shell",shell===pathAt("atlas",old.shell.index)&&same(get(candidate,shell),get(baseline,shell)));
  }catch{check("Candidate registry/shell resolution",false)}
  verifyRegistry(candidate,base,j,"Candidate");
  const pins=j?.runtime_dependency_pins;
  check("Runtime pin inventory is nonempty and unique",Array.isArray(pins)&&pins.length>0&&new Set(pins.map(x=>x?.path)).size===pins.length);
  if(Array.isArray(pins))for(const pin of pins)verifyFile(candidate,"",pin,"Runtime pin "+pin.path);
  const loader=get(candidate,base+"/index.html");
  check("Candidate immutable loader equals production loader",same(loader,get(baseline,"atlas/index.html")));
  const staticPass=failures.length===0;
  check("Numbered candidate pointer on publication ref",same(ptr,get(publication,base+"/current.json")));
  check("Numbered candidate manifest on publication ref",same(manifestBlob,get(publication,manifestPath)));
  check("Numbered candidate loader on publication ref",same(loader,get(publication,base+"/index.html")));
  if(j){
    try{
      const paths=[pathAt(base,j.shell.index),...j.cartridges.map(x=>pathAt(base,x.path)),...(Array.isArray(pins)?pins.map(x=>pathAt("",x.path)):[])];
      for(const p of new Set(paths))check("Publication byte parity "+p,same(get(candidate,p),get(publication,p)));
    }catch{check("Publication dependency resolution",false)}
  }
  return {checks,failures,staticPass,publicationBytesVerified:failures.length===0,publicationReady:false,promotionAuthorised:false,limitations:["Read-only Git object audit; no deployed HTTP, browser, soak, physical-device or complete dynamic dependency proof.","Static integrity is not authorisation or functional acceptance."]};
}
export function selfTest(audit){
  const H="a".repeat(64),J="b".repeat(64);
  const blob=(obj)=>({hash:obj===undefined?H:J,bytes:obj===undefined?1:JSON.stringify(obj).length,text:obj===undefined?"x":JSON.stringify(obj)});
  const entry=(path)=>({id:"a",type:"script",slot:"replace-script",replace_script:"a.js",path,sha256:H,bytes:1});
  const obj=(generation,version,path,shell,pins)=>({schema:"gridatlas.current.v2",architecture:"IMMUTABLE_SHELL_PLUS_HASHED_CARTRIDGES",generation,composition_version:version,cartridge_order:["a"],cartridges:[entry(path)],shell:{index:shell},...(pins?{runtime_dependency_pins:[{path:"tools/pin.mjs",sha256:H,bytes:1}]}:{})});
  const old=obj("202611222343","v9.197","./a.js","./shell.html"),rb=obj("202611222343","v9.197","../../a.js","../../shell.html"),c=obj("202612040240","v9.217","../../a.js","../../shell.html",true),m=obj("202612040240","v9.217","./a.js","./shell.html",true);
  const files={"atlas/current.json":blob(old),"atlas/index.html":blob(),"atlas/v/202611222343/current.json":blob(rb),"atlas/v/202611222343/index.html":blob(),"atlas/a.js":blob(),"atlas/shell.html":blob(),"tools/pin.mjs":blob(),"atlas/v/202612040240/current.json":blob(c),"atlas/v/202612040240/index.html":blob(),"atlas/manifests/202612040240-composition.json":blob(m)};
  const run=(mutate=()=>{})=>{const refs={baseline:{...files},candidate:{...files},publication:{...files}};mutate(refs);return audit({baseline:"baseline",candidate:"candidate",publication:"publication",read:(ref,path)=>refs[ref][path],expectedVersion:"v9.217",expectedGeneration:"202612040240"})};
  const assert=(value,msg)=>{if(!value)throw Error(msg)};
  const cases=[
    ["complete static parity",()=>{const r=run();return r.staticPass&&r.publicationBytesVerified&&!r.publicationReady&&!r.promotionAuthorised}],
    ["unpublished pointer",()=>{const r=run(x=>delete x.publication["atlas/v/202612040240/current.json"]);return r.staticPass&&!r.publicationBytesVerified}],
    ["changed production pointer",()=>!run(x=>x.publication["atlas/current.json"]={...blob(old),hash:H}).staticPass],
    ["rollback absent",()=>!run(x=>delete x.publication["atlas/v/202611222343/current.json"]).staticPass],
    ["rollback loader missing",()=>!run(x=>delete x.publication["atlas/v/202611222343/index.html"]).staticPass],
    ["corrupt cartridge",()=>!run(x=>x.candidate["atlas/a.js"]={hash:J,bytes:1}).staticPass],
    ["wrong pin byte length",()=>!run(x=>x.candidate["tools/pin.mjs"]={hash:H,bytes:2}).staticPass],
    ["publication pin differs",()=>{const r=run(x=>x.publication["tools/pin.mjs"]={hash:J,bytes:1});return r.staticPass&&!r.publicationBytesVerified}],
    ["bad shell",()=>!run(x=>x.candidate["atlas/shell.html"]={hash:J,bytes:1}).staticPass],
    ["duplicate ID",()=>!run(x=>x.candidate["atlas/v/202612040240/current.json"]=blob({...c,cartridges:[entry("../../a.js"),entry("../../a.js")]})).staticPass],
    ["escape path",()=>!run(x=>x.candidate["atlas/v/202612040240/current.json"]=blob({...c,cartridges:[entry("../../../../a.js")]})).staticPass],
    ["forward anchor",()=>!run(x=>x.candidate["atlas/v/202612040240/current.json"]=blob({...c,cartridges:[{...entry("../../a.js"),slot:"after-cartridge",after:"later"}]})).staticPass],
    ["manifest drift",()=>!run(x=>x.candidate["atlas/manifests/202612040240-composition.json"]=blob({...m,cartridges:[entry("./other.js")]})).staticPass],
    ["duplicate pin",()=>!run(x=>x.candidate["atlas/v/202612040240/current.json"]=blob({...c,runtime_dependency_pins:[...c.runtime_dependency_pins,...c.runtime_dependency_pins]})).staticPass],
    ["candidate loader missing",()=>!run(x=>delete x.candidate["atlas/v/202612040240/index.html"]).staticPass],
    ["no publication on static pass alone",()=>!run().publicationReady],
  ];
  for(const [name,test] of cases)assert(test(),name);
  return cases.map(([name])=>name);
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(process.argv[2]==='--self-test'){console.log(JSON.stringify({passed:selfTest(auditRelease)},null,2));}
  else {
    const [baseline,candidate,publication,expectedVersion,expectedGeneration]=process.argv.slice(2);
    for(const ref of [baseline,candidate,publication])if(!/^[a-f0-9]{40}$/.test(ref??''))throw Error('Use exact 40-character commit IDs');
    if(!/^v\d+\.\d+$/.test(expectedVersion??'')||!/^\d{12}$/.test(expectedGeneration??''))throw Error('Specify candidate version and generation');
    const memo=new Map();
    function read(ref,path){
      const key=ref+':'+path;if(memo.has(key))return memo.get(key);
      const bytes=execFileSync('git',['show',key],{maxBuffer:64*1024*1024,stdio:['ignore','pipe','ignore']});
      const result={hash:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,text:path.endsWith('.json')?bytes.toString('utf8'):undefined};
      memo.set(key,result);return result;
    }
    const receipt=auditRelease({baseline,candidate,publication,expectedVersion,expectedGeneration,read});
    console.log(JSON.stringify({baseline,candidate,publication,expectedVersion,expectedGeneration,...receipt},null,2));
    if(!receipt.staticPass||!receipt.publicationBytesVerified)process.exitCode=1;
  }
}
