// CC-001 SUPPORT-06: test-only regression for VEDIC physical tile identity admission.
// Deliberately red against A06 PR180 f590d32a: does not modify its production code.
// A06 owns the fix; this test must turn green on its successor before integration.
import {test} from "node:test";
import assert from "node:assert/strict";
import {withAdmittedRoadRoute} from "../cc001-native/road-consumer.mjs";
import {tileIdentity} from "../vedic/regional-core.mjs";

const dataset = "roads-local";
const revision = "synthetic-revision-1";
const grid = Object.freeze({
  crs: "EPSG:27700", pitch: 2048, origin: [0,0],
  representation: "complete-original-ways.v1"
});
const key = (i,j,representation=grid.representation)=>tileIdentity({
  dataset,revision,crs:grid.crs,pitch:grid.pitch,origin:grid.origin,
  i,j,representation
});
function receipt(i,j,patch={}) {
  return {
    dataset,revision,source_timestamp:"2026-12-07T22:41:09Z",
    attribution:"Synthetic OSM fixture; no live data",licence:"ODbL-1.0",
    crs:grid.crs,pitch_m:grid.pitch,origin:[...grid.origin],tile_i:i,tile_j:j,
    bounds_projected:[i*grid.pitch,j*grid.pitch,(i+1)*grid.pitch,(j+1)*grid.pitch],
    source_sha256:"a".repeat(64),counts:{nodes:0,ways:0,relations:0},
    status:"verified-empty",coverage:"complete",
    coverage_evidence:"Synthetic complete-coverage declaration, test only",
    parquet:null,...patch
  };
}
function emptyTile(keyI,keyJ,receiptI=keyI,receiptJ=keyJ,override={}) {
  return {
    key:key(keyI,keyJ),dataset,revision,state:"empty",
    coverageVerified:true,receipt:receipt(receiptI,receiptJ),...override
  };
}
async function execute(tiles,{required=tiles.map(t=>t.key),gridOverride=grid}={}) {
  const counts={decode:0,route:0};
  const plan={
    dataset,revision,grid:gridOverride,required,tiles,
    start:"123456789012345",end:"123456789012346",
    requestId:"synthetic-test",navigationRevision:1,
    budgets:{maxTiles:16,maxBytes:24*1024*1024}
  };
  const output=await withAdmittedRoadRoute({
    plan,compiler:{buildRoutingGraph(){},routeCandidate(){}},
    decode:async()=>{counts.decode++;throw new Error("verified-empty must not decode");},
    routeAdmitted:async()=>{counts.route++;return {status:"synthetic-route-accepted"};}
  });
  return {output,counts};
}
function rejected(result) {
  assert.equal(result.output?.status,"unavailable",
    "Mismatched VEDIC physical identity must never reach route solver");
  assert.equal(result.counts.decode,0);
  assert.equal(result.counts.route,0);
}
test("canonical keys and distinct physical verified-empty receipts are accepted",async()=>{
  const result=await execute([emptyTile(252,88),emptyTile(253,88)]);
  assert.deepEqual(result.counts,{decode:0,route:1});
  assert.equal(result.output?.status,"synthetic-route-accepted");
});
test("required tile 253/88 cannot be satisfied by receipt for 252/88",async()=>{
  rejected(await execute([emptyTile(253,88,252,88)]));
});
test("two distinct required keys cannot alias one physical receipt",async()=>{
  rejected(await execute([emptyTile(252,88),emptyTile(253,88,252,88)]));
});
test("opaque fixture alias is not an authoritative VEDIC tile identity",async()=>{
  const t=emptyTile(252,88);
  rejected(await execute([{...t,key:"fixture-key"}],{required:["fixture-key"]}));
});
test("representation mismatch cannot be concealed by matching tile indices",async()=>{
  const t=emptyTile(252,88);
  rejected(await execute([{...t,key:key(252,88,"wrong-representation")}],
    {required:[key(252,88,"wrong-representation")]}));
});
test("receipt with mismatching dataset/revision is still rejected",async()=>{
  for(const patch of [{dataset:"other-roads"},{revision:"older-revision"}]) {
    const t=emptyTile(252,88);
    rejected(await execute([{...t,receipt:receipt(252,88,patch)}]));
  }
});
