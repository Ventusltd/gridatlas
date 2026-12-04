// Pure catalogue construction. No runtime or network side effects.
export function catalogue(tree,manifest,manifestPath,sourceCommit,expectedTreeSha) {
  const fail=(message)=>{throw new Error(message)};
  const validPath=p=>typeof p==="string" && p.length>0 && !p.startsWith("/") && !p.includes("\\") && p.split("/").every(x=>x&&x!=="."&&x!=="..");
  if(!/^[a-f0-9]{40}$/.test(sourceCommit))fail("immutable commit required");
  if(!tree||tree.truncated!==false||!Array.isArray(tree.tree))fail("complete recursive tree required");
  if(!/^[a-f0-9]{40}$/.test(expectedTreeSha)||tree.sha!==expectedTreeSha)fail("tree identity mismatch");
  if(!validPath(manifestPath)||!manifestPath.startsWith("atlas/manifests/"))fail("manifest path");
  const blobs=new Map();
  for(const entry of tree.tree) {
    if(entry.type!=="blob")continue;
    if(!validPath(entry.path)||!/^[a-f0-9]{40}$/.test(entry.sha)||!Number.isSafeInteger(entry.size)||entry.size<0||blobs.has(entry.path))fail("invalid or duplicate blob");
    blobs.set(entry.path,entry);
  }
  if(!blobs.has(manifestPath))fail("manifest missing");
  if(!Array.isArray(manifest.cartridges)||!Array.isArray(manifest.cartridge_order)||!Array.isArray(manifest.runtime_dependency_pins))fail("manifest contract missing");
  const ids=new Set(),pins=new Map(),edges=[];
  function pin(path,hash,bytes,role,owner) {
    if(!validPath(path)||!blobs.has(path)||!/^([a-f0-9]{64})$/.test(hash))fail("invalid or missing pin: "+path);
    const blob=blobs.get(path);
    if(blob.mode!=="100644"&&blob.mode!=="100755")fail("pin is not regular file: "+path);
    if(bytes!==undefined&&bytes!==blob.size)fail("pin size mismatch: "+path);
    if(pins.has(path)&&pins.get(path)!==hash)fail("conflicting hashes: "+path);
    pins.set(path,hash);
    edges.push({from:manifestPath,to:path,role,owner,declared_sha256:hash});
  }
  for(const c of manifest.cartridges) {
    if(typeof c.id!=="string"||!c.id||ids.has(c.id)||typeof c.path!=="string"||!c.path.startsWith("./"))fail("invalid cartridge identity");
    ids.add(c.id);pin("atlas/"+c.path.slice(2),c.sha256,c.bytes,"cartridge",c.id);
  }
  if(manifest.cartridge_order.length!==ids.size||new Set(manifest.cartridge_order).size!==ids.size||manifest.cartridge_order.some(x=>!ids.has(x)))fail("cartridge order mismatch");
  const dependencyPaths=new Set();
  for(const d of manifest.runtime_dependency_pins) {
    if(dependencyPaths.has(d.path))fail("duplicate dependency pin: "+d.path);
    dependencyPaths.add(d.path);pin(d.path,d.sha256,d.bytes,"runtime-dependency",null);
  }
  const selected=[...blobs.values()].filter(x=>pins.has(x.path)||x.path===manifestPath||/^(tools\/(?:satnav|vedic)\/|atlas\/modules\/|atlas\/cartridges\/)/.test(x.path)||/^tools\/proofs\/.*(?:orient|satnav|vedic)/i.test(x.path));
  const compare=(a,b)=>a<b?-1:a>b?1:0;
  const entries=selected.sort((a,b)=>compare(a.path,b.path)).map(x=>({path:x.path,blob:x.sha,bytes:x.size,mode:x.mode,role:x.path===manifestPath?"manifest":pins.has(x.path)?"declared-runtime":/\.(?:test|spec)\.[^.]+$|(?:browser|proof)\.[^.]+$/.test(x.path)?"test-or-proof":"source-or-support",declared_sha256:pins.get(x.path)??null}));
  return {schema:"kuiper-source-catalogue-v1",source_commit:sourceCommit,tree_sha:expectedTreeSha,generation:manifest.generation,version:manifest.version,manifest_path:manifestPath,manifest_blob:blobs.get(manifestPath).sha,cartridge_order:[...manifest.cartridge_order],counts:{repository_blobs:blobs.size,selected:entries.length,unique_pinned_paths:pins.size,cartridges:ids.size,dependencies:dependencyPaths.size},limitations:["Declared dependency edges are not a parsed import graph. The caller must resolve expectedTreeSha from the immutable commit object.","SHA-256 declarations are recorded, not recomputed from Git blob bytes.","Catalogue roles do not establish execution or acceptance."],entries,edges};
}

export function selfTest(catalogue) {
 const sha="a".repeat(40), hash="b".repeat(64), mp="atlas/manifests/test.json";
 const tree={sha,truncated:false,tree:[{type:"blob",path:mp,sha,size:3,mode:"100644"},{type:"blob",path:"atlas/modules/a.js",sha,size:4,mode:"100644"},{type:"blob",path:"tools/satnav/b.mjs",sha,size:5,mode:"100644"}]};
 const m={generation:"test",version:"test",cartridge_order:["a"],cartridges:[{id:"a",path:"./modules/a.js",sha256:hash,bytes:4}],runtime_dependency_pins:[{path:"tools/satnav/b.mjs",sha256:hash,bytes:5}]};
 let passed=0;const check=(ok)=>{if(!ok)throw Error("self-test failure "+passed);passed++};const clone=x=>JSON.parse(JSON.stringify(x));
 const run=(t=tree,v=m,p=mp,s=sha)=>catalogue(t,v,p,s,sha);
 const rejects=(f)=>{let failed=false;try{f()}catch(e){failed=true}check(failed)};
 const out=run();check(out.counts.selected===3);check(out.counts.unique_pinned_paths===2);check(out.edges.length===2);check(out.entries[0].path===mp);check(out.entries[1].declared_sha256===hash);check(JSON.stringify(out)===JSON.stringify(run({...tree,tree:[...tree.tree].reverse()}))); 
 rejects(()=>run({...tree,truncated:true}));rejects(()=>run({...tree,sha:"c".repeat(40)}));rejects(()=>run(tree,m,mp,"main"));rejects(()=>run({...tree,tree:tree.tree.slice(1)}));rejects(()=>run({...tree,tree:[...tree.tree,tree.tree[0]]}));
 for(const edit of [v=>v.cartridge_order=[],v=>v.cartridge_order=["a","a"],v=>v.cartridges[0].path="./../outside",v=>v.cartridges[0].sha256="bad",v=>v.cartridges[0].bytes=99,v=>v.runtime_dependency_pins[0].path="missing",v=>v.runtime_dependency_pins.push(v.runtime_dependency_pins[0]),v=>v.runtime_dependency_pins.push({path:"atlas/modules/a.js",sha256:"c".repeat(64),bytes:4}),v=>v.cartridges.push(v.cartridges[0])]){let v=clone(m);edit(v);rejects(()=>run(tree,v))}
 rejects(()=>run({...tree,tree:tree.tree.map(x=>x.path.endsWith("a.js")?{...x,mode:"120000"}:x)}));
 return passed;
}
