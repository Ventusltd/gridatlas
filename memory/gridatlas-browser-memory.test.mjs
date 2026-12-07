import test from "node:test";
import assert from "node:assert/strict";
import {createHash,webcrypto} from "node:crypto";
import {tileCover} from "../tools/vedic/regional-core.mjs";
import {planDemand,createBrowserMemory} from "./gridatlas-browser-memory.mjs";

const center=[1024,1024], data=Uint8Array.of(1,2,3);
const sha256=createHash("sha256").update(data).digest("hex");
const row=t=>({i:t.i,j:t.j,url:"https://example.invalid/"+t.i+"/"+t.j,bytes:data.length,sha256});
const catalogue=tileCover([center],{radius:10000}).map(row);
const base={center,catalogue,dataset:"roads",revision:"r1",representation:"parquet"};

test("10km circle is larger than a 10km square; admission remains bounded",()=>{
  const plan=planDemand(base);
  assert.equal(plan.requested,catalogue.length);
  assert.ok(plan.requested>16);
  assert.equal(plan.desired.length,16);
  assert.ok(plan.reservedRawEstimate<=24*1024*1024);
  assert.equal(plan.missing.length,0);
  assert.equal(plan.complete,false);
  assert.equal(plan.deferred.length+plan.desired.length,plan.requested);
});

test("upcoming corridor gets priority, overlapping tiles are unique",()=>{
  const plan=planDemand({...base,upcoming:[[5120,1024]]});
  const ids=plan.desired.map(x=>JSON.parse(x.key));
  assert.ok(ids.some(x=>x[8]===2&&x[9]===0));
  assert.equal(new Set(plan.desired.map(x=>x.key)).size,plan.desired.length);
});

test("missing, oversized and duplicate data are not silently accepted",()=>{
  const plan=planDemand({...base,catalogue:[{...catalogue[0],bytes:100*1024*1024}]});
  assert.equal(plan.desired.length,0);
  assert.equal(plan.deferred.length,1);
  assert.equal(plan.missing.length,plan.requested-1);
  assert.throws(()=>planDemand({...base,catalogue:[catalogue[0],catalogue[0]]}),/duplicate/);
  assert.throws(()=>planDemand({...base,catalogue:[{...catalogue[0],sha256:"bad"}]}),/integrity/);
});

test("verified session reuses identical demand and closes",async()=>{
  let calls=0;
  const memory=createBrowserMemory({policy:{radius:0,maxEntries:1},
    subtle:webcrypto.subtle,fetcher:async()=>{calls++;return new Response(data);}});
  const input={...base,catalogue:[row({i:0,j:0})]};
  const plan=memory.update(input);
  await memory.idle();
  assert.equal(calls,1);
  assert.equal(memory.borrow(plan.desired[0].key,b=>assert.deepEqual(b,data)),true);
  memory.update(input);
  await memory.idle();
  assert.equal(calls,1);
  await memory.close();
  assert.equal(memory.snapshot().rawOwnedBytes,0);
  assert.throws(()=>memory.update(input),/closed/);
});
