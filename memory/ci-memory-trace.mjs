// A04 trace producer: exercise the actual memory authority, not a replacement cache.
import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {createPageMemory} from "./gridatlas-browser-memory.mjs";

const sampleUrl=process.argv[2];
const real=Boolean(sampleUrl);
const size=184433;
const synthetic=Uint8Array.from({length:size},(_,i)=>i%251);
const digest=b=>createHash("sha256").update(b).digest("hex");
const sha=real?"e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89":digest(synthetic);
if(real && sampleUrl!=="https://raw.githubusercontent.com/Ventusltd/roads-local/9b7ff47edac01754612df6c7ccabd054108cf926/published/cc001-a03/252-88/e244a3ffe616ea706bbf7b2247131712aafbf94c5b788c4ef96b65fc12ae6d89/local-252-88.parquet")
  throw Error("expected immutable A03 raw URL");
const policy={radius:0,maxBytes:24*1024*1024,maxEntries:1,maxConcurrent:1};
const auxiliaryMaxBytes=size;
const base={dataset:"roads-local",revision:"2026-12-07T22:41:09Z-ef374fb93c3a47023bbe377fe4e365fd9e1e549a6812ee3d57b02843407ad3a4",representation:"complete-original-ways.v1",crs:"EPSG:27700"};
const a={...base,center:[252*2048+1024,88*2048+1024],catalogue:[{i:252,j:88,bytes:size,sha256:sha,url:sampleUrl??"https://example.invalid/a"}]};
const b={...base,center:[253*2048+1024,88*2048+1024],catalogue:[{i:253,j:88,bytes:size,sha256:sha,url:"https://example.invalid/b"}]};
const events=[];
let requests=0,aborts=0,releaseDelayed;
const page=createPageMemory({policy,auxiliaryMaxBytes,subtle:webcrypto.subtle,
  fetcher:async(url,opts)=>{
    requests++;
    if(real)return fetch(url,opts);
    if(url.endsWith("/a")&&requests===1){
      opts.signal.addEventListener("abort",()=>aborts++,{once:true});
      await new Promise(resolve=>{releaseDelayed=resolve;});
    }
    return new Response(synthetic);
  }});
function mark(stage,ids=[]){
  events.push({stage,requests,aborts,snapshot:page.snapshot(),
    consumers:Object.fromEntries(ids.map(id=>[id,page.status(id)]))});
}
try{
  page.updateDemand("display",a);
  page.updateDemand("paths",a);
  mark("shared-pending",["display","paths"]);
  if(!real){
    page.updateDemand("route",b,10);
    mark("cancel-overlap",["display","paths","route"]);
    assert.equal(aborts,1);
    assert.equal(requests,1);
    releaseDelayed();
    await page.idle();
    mark("replacement-ready",["display","paths","route"]);
    assert.equal(page.status("route").ready.length,1);
    assert.equal(page.status("display").ready.length,0);
    page.removeDemand("route");
  }
  await page.idle();
  mark("shared-ready",["display","paths"]);
  const key=page.status("display").ready[0];
  assert.ok(key);
  assert.equal(page.status("paths").ready[0],key);
  const lease=page.reserveAuxiliary("display",{bytes:size,kind:"verified-private-copy"});
  assert.ok(lease);
  let copied;
  assert.ok(page.borrow("display",key,buf=>{copied=buf.slice();}));
  assert.equal(copied.byteLength,size);
  assert.equal(digest(copied),sha);
  assert.equal(page.reserveAuxiliary("paths",{bytes:1,kind:"over-budget"}),null);
  mark("copy-owned",["display","paths"]);
  page.removeDemand("display");
  mark("copy-after-remove",["paths"]);
  copied=null;
  assert.equal(lease.release(),true);
  assert.equal(lease.release(),false);
  mark("copy-released",["paths"]);
  page.removeDemand("paths");
  await page.close();
  mark("closed");
  process.stdout.write(JSON.stringify({
    schema:"cc001.memory.trace.v1",mode:real?"live-partial":"controlled",
    coverage:real?"partial-source-candidate-not-complete":"synthetic",
    navigationAccepted:false,processMemoryMeasured:false,
    source:{bytes:size,sha256:sha,url:sampleUrl??null},
    limits:{rawBytes:policy.maxBytes,entries:policy.maxEntries,concurrent:policy.maxConcurrent,auxiliaryBytes:auxiliaryMaxBytes},
    events
  })+"\n");
}finally{
  releaseDelayed?.();
  await page.close();
}
