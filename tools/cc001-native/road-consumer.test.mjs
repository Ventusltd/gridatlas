import {test} from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {validateRoadReceipt,parseRoadRows,decodeBorrowedRoadTile,withAdmittedRoadRoute} from "./road-consumer.mjs";

const sampleBytes = new Uint8Array([1,2,3]);
const sampleHash = "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81";
const ids = ["9007199254740993","9007199254740995"];
const limits = {maxRows:20,maxJsonChars:2048};
const node = (id,lat=51.52,lon=-0.31)=>({id,lat,lon,tags:{}});
const way = {id:"100",nodes:ids,tags:{highway:"footway",foot:"yes"}};
const record = (kind,ordinal,obj)=>({record_type:kind,osm_id:obj.id,source_ordinal:BigInt(ordinal),tile_i:252,tile_j:88,record_json:JSON.stringify(obj)});
const fixtureRows = ()=>[record("nodes",0,node(ids[0])),record("nodes",1,node(ids[1],51.521)),record("ways",0,way)];
function receipt(overrides={}) {
  return {dataset:"roads-local",revision:"fixture-r1",source_timestamp:"2026-12-07T22:41:09Z",
    attribution:"© OpenStreetMap contributors",licence:"ODbL-1.0",
    crs:"EPSG:27700",pitch_m:2048,origin:[0,0],tile_i:252,tile_j:88,
    bounds_projected:[252*2048,88*2048,253*2048,89*2048],source_sha256:"a".repeat(64),
    counts:{nodes:2,ways:1,relations:0},status:"published-candidate",coverage:"complete",
    parquet:{file:"local-252-88.parquet",tile_i:252,tile_j:88,rows:3,bytes:3,sha256:sampleHash,source_sha256:"b".repeat(64),duckdb:"1.3.2",compression:"ZSTD"},...overrides};
}
const emptyReceipt = ()=>receipt({status:"verified-empty",counts:{nodes:0,ways:0,relations:0},parquet:null,coverage_evidence:"fixture-only complete coverage"});
const parse = (rows=fixtureRows(),r=receipt(),l=limits)=>parseRoadRows(rows,validateRoadReceipt(r),l);
function harness(options={}) {
  const events=[];
  const rows=options.rows??fixtureRows();
  const buf=new Uint8Array(options.bytes??sampleBytes);
  let name, releases=0, queryCount=0, copied;
  let hook = options.hook??(()=>{});
  const event = e=>{events.push(e);hook(e);if(options.fail===e)throw new Error("fixture "+e+" failure");};
  const database={
    async registerFileBuffer(n,b){name=n;copied=[...b];event("register");},
    async connect(){event("connect");return {
      async query(sql){
        assert.ok(sql.includes("read_parquet('"+name+"')"));
        assert.ok(!sql.includes("https://"));
        const ordinal=++queryCount;
        event(ordinal===1?"preflight":"query");
        if(ordinal===1)return {toArray:()=>[{rows:options.summaryRows??BigInt(rows.length),chars:options.summaryChars??BigInt(rows.reduce((n,r)=>n+r.record_json.length,0))}]};
        return {toArray:()=>rows.map(r=>({toJSON:()=>r}))};
      },
      async close(){event("close");if(options.closeFails)throw new Error("fixture close failure");}
    };},
    async dropFile(n){assert.equal(n,name);event("drop");}
  };
  const memory={borrow(c,k,fn){
    assert.equal(c,"walking");
    assert.equal(k,"fixture-key");
    event("borrow");
    if(options.notAdmitted)return false;
    fn(buf);
    if(options.doubleBorrow)fn(buf);
    if(options.mutateAfterBorrow)buf.fill(9);
    return true;
  }};
  const runtime={promise:Promise.resolve({database})};
  const reserve = r=>{
    event("reserve");assert.equal(r.rawBytes,3);assert.ok(r.estimatedBytes>3);
    if(options.deny)return null;
    return {release(){releases++;event("release");}};
  };
  const run=(overrides={})=>decodeBorrowedRoadTile({memory,consumer:"walking",key:"fixture-key",receipt:receipt(),runtime,reserve,limits,crypto:webcrypto,...overrides});
  return {events,run,get releases(){return releases;},get copied(){return copied;},get queryCount(){return queryCount;}};
}

test("A03 published candidate validates without certifying geographic coverage",()=>{
  const r=validateRoadReceipt(receipt());
  assert.equal(r.kind,"packed");assert.equal(r.rows,3);assert.equal(r.bytes,3);
  assert.equal(r.i,252);assert.equal(r.j,88);assert.ok(Object.isFrozen(r));
  assert.ok(Object.isFrozen(r.counts));assert.equal(r.coverageVerified,undefined);
});
test("physical grid rejects displaced origin, bounds, wrong CRS, fractional index and unsafe arithmetic",()=>{
  for(const patch of [{origin:[1,0]},{bounds_projected:[0,0,2048,2048]},{crs:"EPSG:4326"},{tile_i:252.5},{tile_i:Number.MAX_SAFE_INTEGER},{pitch_m:1000}]){
    assert.throws(()=>validateRoadReceipt(receipt(patch)));
  }
});
test("rejects absent licence, invalid dates, false counts, malformed source digests",()=>{
  for(const patch of [{licence:""},{source_timestamp:"not a date"},{counts:{nodes:2,ways:-1,relations:0}},{counts:{nodes:2,ways:1,relations:0,other:0}},{source_sha256:"invalid"}]){
    assert.throws(()=>validateRoadReceipt(receipt(patch)));
  }
});
test("rejects malformed packed receipt and path injection",()=>{
  for(const patch of [{rows:4},{tile_i:253},{bytes:0},{sha256:"0"},{compression:"SNAPPY"},{duckdb:"1.4.0"},{file:"../local.parquet"},{file:"a' OR 1=1.parquet"}]){
    assert.throws(()=>validateRoadReceipt(receipt({parquet:{...receipt().parquet,...patch}})));
  }
});
test("verified empty requires zero counts and evidence; missing cannot masquerade as empty",()=>{
  assert.equal(validateRoadReceipt(emptyReceipt()).kind,"empty");
  for(const patch of [{coverage_evidence:""},{counts:{nodes:1,ways:0,relations:0}},{parquet:receipt().parquet},{status:"missing"}]){
    assert.throws(()=>validateRoadReceipt({...emptyReceipt(),...patch}));
  }
});
test("original identifiers larger than JS safe integer remain distinct strings",()=>{
  const r=parse();
  assert.deepEqual(r.source.nodes.map(n=>n.id),ids);
  assert.deepEqual(r.source.ways[0].nodes,ids);
  assert.equal(r.source.ways[0].tags.foot,"yes");
  assert.equal(r.rows,3);assert.ok(r.decodedJsonChars>0);
});
test("ordinal order reconstructed irrespective of transport row order",()=>{
  const r=parse(fixtureRows().reverse());
  assert.deepEqual(r.source.nodes.map(n=>n.id),ids);
});
test("row count and decode limits are explicit rather than unbounded",()=>{
  assert.throws(()=>parse(fixtureRows().slice(0,2)),/row count/);
  assert.throws(()=>parse(fixtureRows(),receipt(),{maxRows:2,maxJsonChars:2048}),/row count/);
  assert.throws(()=>parse(fixtureRows(),receipt(),{maxRows:20,maxJsonChars:1}),/JSON budget/);
  assert.throws(()=>parse(fixtureRows(),receipt(),{maxRows:20}),/limits/);
});
test("rejects wrong tile identity, unknown record kind, duplicate source ID and ordinal",()=>{
  const rows=fixtureRows();
  for(const patch of [{tile_i:251},{record_type:"toString"},{osm_id:ids[0]},{source_ordinal:0n}]){
    assert.throws(()=>parse([rows[0],{...rows[1],...patch},rows[2]]));
  }
});
test("rejects numerical OSM ID, mismatching JSON identity and invalid node coordinates",()=>{
  const rows=fixtureRows();
  for(const replacement of [{...rows[0],osm_id:Number(ids[0])},record("nodes",0,node(ids[0],91)),{...rows[0],record_json:JSON.stringify(node(ids[1]))},{...rows[0],record_json:"{"}]){
    assert.throws(()=>parse([replacement,rows[1],rows[2]]));
  }
});
test("rejects invalid way membership and non-string tag values",()=>{
  for(const replacement of [{...way,nodes:[ids[0]]},{...way,nodes:[ids[0],5]},{...way,tags:{foot:true}}]){
    const rows=fixtureRows();rows[2]=record("ways",0,replacement);
    assert.throws(()=>parse(rows));
  }
});
test("restriction member order and role retained for inherited graph validation",()=>{
  const rel={id:"200",members:[{type:"way",ref:"100",role:"from"},{type:"node",ref:ids[0],role:"via"},{type:"way",ref:"100",role:"to"}],tags:{type:"restriction",restriction:"no_u_turn"}};
  const r=receipt({counts:{nodes:2,ways:1,relations:1},parquet:{...receipt().parquet,rows:4}});
  const decoded=parse([...fixtureRows(),record("relations",0,rel)],r);
  assert.deepEqual(decoded.source.relations,[rel]);
  assert.throws(()=>parse([...fixtureRows(),record("relations",0,{...rel,members:[{type:"bad",ref:"100",role:"from"}]})],r));
});
test("successful decode queries verified buffer and retains shared lease until explicit release",async()=>{
  const h=harness({mutateAfterBorrow:true});
  const out=await h.run();
  assert.deepEqual(h.copied,[1,2,3]);
  assert.deepEqual(h.events,["reserve","borrow","register","connect","preflight","query","close","drop"]);
  assert.equal(h.releases,0);assert.equal(out.rows,3);
  assert.deepEqual(out.source.nodes.map(n=>n.id),ids);
  out.release();out.release();assert.equal(h.releases,1);
});
test("reservation denied means no borrow, query or connection",async()=>{
  const h=harness({deny:true});await assert.rejects(h.run(),/reservation denied/);
  assert.deepEqual(h.events,["reserve"]);assert.equal(h.releases,0);
});
test("missing reservation function and missing shared runtime fail closed before borrowing",async()=>{
  const h=harness();
  await assert.rejects(h.run({reserve:null}),/reservation required/);
  await assert.rejects(h.run({runtime:null}),/runtime unavailable/);
  assert.deepEqual(h.events,[]);
});
test("missing or wrongly sized admitted buffer releases reservation",async()=>{
  for(const opt of [{notAdmitted:true},{bytes:[1,2]},{doubleBorrow:true}]){
    const h=harness(opt);await assert.rejects(h.run());
    assert.deepEqual(h.events,["reserve","borrow","release"]);assert.equal(h.releases,1);
  }
});
test("tampered bytes fail digest prior to shared runtime registration",async()=>{
  const h=harness({bytes:[1,2,4]});
  await assert.rejects(h.run(),/digest mismatch/);
  assert.deepEqual(h.events,["reserve","borrow","release"]);
});
test("metadata preflight prevents materialising oversized or inconsistent Parquet",async()=>{
  for(const opt of [{summaryRows:4n},{summaryChars:100000n}]){
    const h=harness(opt);await assert.rejects(h.run(),/preflight/);
    assert.equal(h.queryCount,1);assert.equal(h.releases,1);
    assert.deepEqual(h.events.slice(-3),["close","drop","release"]);
  }
});
test("query, connection and cleanup failures release owned resources",async()=>{
  for(const stage of ["connect","preflight","query","close","drop"]){
    const h=harness({fail:stage});await assert.rejects(h.run(),/failure/);
    assert.equal(h.releases,1);assert.ok(h.events.includes("drop"));
    if(stage!=="connect")assert.ok(h.events.includes("close"));
  }
});
test("multiple failures retain diagnostic causes rather than masking query failure",async()=>{
  const h=harness({fail:"query",closeFails:true});
  await assert.rejects(h.run(),e=>e instanceof AggregateError&&e.errors.length===2&&e.errors[0].message.includes("query"));
  assert.equal(h.releases,1);
});
test("cancel before admission, after register and after query",async()=>{
  for(const stage of ["before","register","query"]){
    const ac=new AbortController();
    const h=harness({hook:e=>{if(e===stage)ac.abort();}});
    if(stage==="before")ac.abort();
    await assert.rejects(h.run({signal:ac.signal}),{name:"AbortError"});
    if(stage==="before")assert.deepEqual(h.events,[]);
    else{assert.equal(h.releases,1);assert.ok(h.events.includes("drop"));}
    if(stage==="register")assert.ok(!h.events.includes("connect"));
  }
});
const planFixture = ()=>({dataset:"roads-local",revision:"fixture-r1",required:["k1","k2"],start:ids[0],end:ids[1],
  tiles:[{key:"k1",dataset:"roads-local",revision:"fixture-r1",state:"ready",coverageVerified:true,receipt:receipt()},
    {key:"k2",dataset:"roads-local",revision:"fixture-r1",state:"empty",coverageVerified:true,receipt:emptyReceipt()}]});
function routeHarness(options={}) {
  let decodes=0,routes=0,releases=0;
  const compiler={buildRoutingGraph:()=>{},routeCandidate:()=>{}};
  const decode=async(tile,signal)=>{
    decodes++;
    if(options.failDecode===tile.key)throw new Error("fixture decode");
    options.onDecode?.(tile,signal);
    return {source:parse().source,release(){releases++;if(options.failRelease)throw new Error("fixture release");}};
  };
  const routeAdmitted=async(req,actual)=>{
    routes++;assert.equal(actual,compiler);
    assert.equal(req.tiles.length,2);
    assert.equal(req.tiles[0].verified,true);
    assert.ok(req.tiles.every(tile=>tile.coverage==="complete"));
    assert.deepEqual(req.tiles[1].source,{nodes:[],ways:[],relations:[]});
    assert.deepEqual(req.required,["k1","k2"]);
    if(options.failRoute)throw new Error("fixture route");
    return {status:"fixture-route",distance:100};
  };
  return {run:(plan=planFixture(),signal)=>withAdmittedRoadRoute({plan,decode,routeAdmitted,compiler,signal}),
    stats:()=>({decodes,routes,releases})};
}
test("route handoff preserves A05 interface and releases temporary source after compact result",async()=>{
  const h=routeHarness();const result=await h.run();
  assert.equal(result.status,"fixture-route");assert.deepEqual(h.stats(),{decodes:1,routes:1,releases:1});
});
test("missing, deferred, failed, pending and unverified coverage never reach decode or graph",async()=>{
  for(const state of ["missing","deferred","failed","pending","ready"]){
    const p=planFixture();p.tiles[0].state=state;p.tiles[0].coverageVerified=false;
    const h=routeHarness();assert.equal((await h.run(p)).reason,"incomplete-admission");
    assert.deepEqual(h.stats(),{decodes:0,routes:0,releases:0});
  }
});
test("duplicate required key, duplicate receipt and mixed revision reject before graph",async()=>{
  for(const mutate of [p=>p.required.push("k1"),p=>p.tiles.push(p.tiles[0]),p=>p.tiles[1].revision="old"]){
    const p=planFixture();mutate(p);const h=routeHarness();
    assert.equal((await h.run(p)).status,"unavailable");
    assert.deepEqual(h.stats(),{decodes:0,routes:0,releases:0});
  }
});
test("A01 acquired sample is not silently promoted to A03 published candidate",async()=>{
  const p=planFixture();p.tiles[0].receipt.status="acquired";
  const h=routeHarness();assert.equal((await h.run(p)).status,"unavailable");
  assert.deepEqual(h.stats(),{decodes:0,routes:0,releases:0});
});
test("failure in later receipt validation releases earlier decoded source",async()=>{
  const p=planFixture();p.tiles[1].receipt.coverage_evidence="";
  const h=routeHarness();assert.equal((await h.run(p)).status,"unavailable");
  assert.deepEqual(h.stats(),{decodes:1,routes:0,releases:1});
});
test("route failure, cleanup failure and stale result do not publish successful guidance",async()=>{
  for(const opt of [{failRoute:true},{failRelease:true}]){
    const h=routeHarness(opt);assert.equal((await h.run()).status,"unavailable");
    assert.deepEqual(h.stats(),{decodes:1,routes:1,releases:1});
  }
  const ac=new AbortController();
  const h=routeHarness({onDecode:()=>ac.abort()});
  assert.equal((await h.run(planFixture(),ac.signal)).status,"unavailable");
  assert.deepEqual(h.stats(),{decodes:1,routes:0,releases:1});
});

test("A03 partial or unknown receipt coverage overrides accidental caller coverage flag",async()=>{
  for(const coverage of ["partial-source-candidate-not-complete",undefined]){
    const p=planFixture();p.tiles[0].receipt.coverage=coverage;
    const h=routeHarness();assert.equal((await h.run(p)).reason,"incomplete-coverage");
    assert.deepEqual(h.stats(),{decodes:0,routes:0,releases:0});
  }
});
test("A04 page-wide auxiliary reservation can be injected without another memory authority",async()=>{
  let releases=0,reservations=0;
  const memory={borrow(id,key,fn){fn(sampleBytes);return true;},
    reserveAuxiliary(id,req){assert.equal(id,"walking");assert.equal(req.kind,"road-decode");assert.ok(req.bytes>3);reservations++;
      return {release(){releases++;}};}};
  const h=harness();
  const decoded=await h.run({memory,reserve:undefined});
  assert.equal(reservations,1);assert.equal(releases,0);
  decoded.release();decoded.release();assert.equal(releases,1);
});
test("A04 page-wide auxiliary budget denial does not initiate borrow",async()=>{
  let borrowed=false;
  const memory={borrow(){borrowed=true;return false;},reserveAuxiliary(){return null;}};
  const h=harness();
  await assert.rejects(h.run({memory,reserve:undefined}),/reservation denied/);
  assert.equal(borrowed,false);assert.deepEqual(h.events,[]);
});
