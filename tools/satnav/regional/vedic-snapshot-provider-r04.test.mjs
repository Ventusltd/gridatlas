import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createSnapshotProvider,snapshot} from './vedic-snapshot-provider-r04.mjs';
import * as maths from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import {buildRoutingGraph} from '../../vedic/snapshot-routing-r04.mjs';
import {readVerifiedShard} from '../../vedic/regional-io.mjs';
const raw=process.argv[2]?readFileSync(process.argv[2]):Buffer.from(await readVerifiedShard(snapshot,{subtle:webcrypto.subtle}));assert.equal(raw.length,snapshot.bytes);
let calls=0;
const p=createSnapshotProvider({maths,subtle:webcrypto.subtle,fetcher:async(url,opts)=>{assert.equal(url,snapshot.url);assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.credentials,'omit');assert.equal(opts.body,undefined);calls++;return new Response(raw);}});
const make=(mode,origin,target,objective='shortest')=>({mode,origin,target,objective,requestId:1,revision:2,signal:new AbortController().signal});
assert.equal((await p(make('walking',[0,0],[0,1]))).reason,'outside-oxford-snapshot');assert.equal(calls,0);
for(const mode of ['walking','driving']){
 const graph=buildRoutingGraph(JSON.parse(raw),mode);let successes=0;
 for(const e of graph.edges){const a=graph.sourceVertices.get(e.from),b=graph.sourceVertices.get(e.to),origin=[a.lon,a.lat],target=[b.lon,b.lat];const r=await p(make(mode,origin,target));if(r.eligible){assert.equal(r.accessVerified,false);assert.equal(r.graphRevision,snapshot.sha256);assert.equal(r.revision,2);assert.ok(r.geometry.coordinates.length>=2);successes++;}}
 assert.ok(successes>0,mode+' must produce a real snapshot route');console.log(mode,successes,'real snapshot edge journeys');
}
assert.equal(calls,2);
const corrupt=createSnapshotProvider({maths,subtle:webcrypto.subtle,fetcher:async()=>new Response(new Uint8Array(raw.length))});
await assert.rejects(corrupt(make('walking',[-1.2582305,51.7527993],[-1.258093,51.7528296])),/digest mismatch/);
console.log('KUIPER-R04 VEDIC snapshot provider PASS; no claim of live access or full regional coverage');
