# KUIPER-R04 — routing engineering evidence

CC-001 / The Course of Time. Source baseline `65e795c606e60a9811b6a079354c15e8199f05fc`. Candidate source `c5597b28bdba754141c26209a5289d1605050306`. V9.197 production protected. No numbered runtime integration, no milestone advancement.

**Executed evidence:** exact committed function readback and regression functions in V8: 25,639 checks, 5,880 independent Bellman-Ford comparisons; pinned Oxford topology SHA-256 verified, 371,462 bytes; 327 comparisons against inherited sort/pop search, including identical edge sequences and refusals. Node module-loading, provider integration, browser and soak tests remain pending. Initial V8 harness import-strip error corrected before successful execution; not a routing implementation failure. Native container network DNS unavailable.

**Reproduction:** `node tools/vedic/snapshot-routing-r04.test.mjs`; `node tools/vedic/snapshot-routing-r04-fixture.test.mjs /path/to/topology.json`; `node tools/satnav/regional/vedic-snapshot-provider-r04.test.mjs /path/to/topology.json`. The fixture must match its pinned digest. Integrator must add derivative dependency pins and validate the actual numbered browser composition; do not modify historical pins in place.

**Scope limit:** documentation covers the exact five additive files in logical fragments. The programme's 1,000 substantive commentary-line target is not met; no padding is supplied. Route deviation, real road coverage and device acceptance remain outstanding.

## tools/vedic/snapshot-routing-r04.mjs

<table><thead><tr><th>Exact source fragment</th><th>Engineering commentary</th></tr></thead><tbody>
<tr><td><p>Lines 1–4</p><pre><code>// SPDX-License-Identifier: Apache-2.0
// KUIPER-R04 isolated candidate. Existing V9.217 runtime pins are unchanged.
// Reuse the inherited topology compiler and graph construction; replace only the route search.
export {buildRoutingGraph,weakComponents} from './snapshot-routing.mjs';</code></pre></td><td>Additive derivative, preserving immutable V9.217 module paths. Re-exports the exact inherited graph construction; no new road eligibility policy.</td></tr>
<tr><td><p>Lines 5–7</p><pre><code>export function routeCandidate(g,start,end,objective="shortest",options={}){
  const fail=reason=&gt;({status:"unavailable",reason});
  const {maxStates=100000,maxQueued=Math.min(1000000,maxStates*4),maxDiscovered=Math.min(1000000,maxStates*4),maxTransitions=Math.min(5000000,maxStates*32)}=options;</code></pre></td><td>The four independent work ceilings address expansion, retained best-state entries, pending queue entries and attempted transitions. Default provider maxStates=20,000 implies 80,000 queue/discovery entries and 640,000 attempted transitions. These are counts, not a guarantee of wall-clock latency or memory bytes.</td></tr>
<tr><td><p>Lines 8–12</p><pre><code>  if(!["shortest","estimated-fastest"].includes(objective)||objective==="estimated-fastest"&amp;&amp;g.mode!=="driving")return fail("objective");
  if(g.issues.length)return fail("unresolved-topology");
  if(!g.active.has(start)||!g.active.has(end))return fail("endpoint-not-in-eligible-graph");
  if(![maxStates,maxQueued,maxDiscovered,maxTransitions].every(n=&gt;Number.isSafeInteger(n)&amp;&amp;n&gt;0))return fail("invalid-budget");
  if(objective==="estimated-fastest"&amp;&amp;g.edges.some(e=&gt;e.ms===null))return fail("unresolved-speed-model");</code></pre></td><td>Reject unsupported objectives, graph issues, inactive endpoints, invalid budgets and incomplete speed models before searching. Fastest is only a model estimate; shortest remains available where speed is unknown.</td></tr>
<tr><td><p>Lines 13–18</p><pre><code>  // Stable priority: for equal cost, last inserted wins, matching the inherited sort/pop.
  const heap=[],less=(a,b)=&gt;a.cost&lt;b.cost||a.cost===b.cost&amp;&amp;a.serial&gt;b.serial;
  function push(q){
    let i=heap.length;heap.push(q);
    while(i&gt;0){const p=(i-1)&gt;&gt;1;if(!less(heap[i],heap[p]))break;[heap[i],heap[p]]=[heap[p],heap[i]];i=p;}
  }</code></pre></td><td>Binary min-heap inserts in logarithmic time; equal-cost preference uses insertion serial descending to retain legacy tie order. The parent index uses bitwise integer arithmetic; default ceilings keep it well within range.</td></tr>
<tr><td><p>Lines 19–24</p><pre><code>  function pop(){
    const first=heap[0],last=heap.pop();
    if(heap.length){heap[0]=last;let i=0;
      for(;;){const l=i*2+1,r=l+1;let j=i;if(l&lt;heap.length&amp;&amp;less(heap[l],heap[j]))j=l;if(r&lt;heap.length&amp;&amp;less(heap[r],heap[j]))j=r;if(j===i)break;[heap[i],heap[j]]=[heap[j],heap[i]];i=j;}
    }return first;
  }</code></pre></td><td>Pop removes minimum-cost entry and sifts the replacement down. No complete queue sort occurs per expansion. Empty queue is checked by the caller.</td></tr>
<tr><td><p>Lines 25–28</p><pre><code>  let serial=0,expanded=0,transitions=0,peakQueued=1;
  const first={node:start,last:null,cost:0,mm:0,ms:0,prev:null,serial:serial++};
  const key=q=&gt;JSON.stringify([q.node,q.last]),best=new Map([[key(first),0]]);
  push(first);</code></pre></td><td>Initial state has zero distance and time, no predecessor and no incoming edge. Node plus incoming edge is the state identity, preserving turn restrictions; a node-only search would conflate permissible turns.</td></tr>
<tr><td><p>Lines 29–31</p><pre><code>  while(heap.length){
    const q=pop();if(q.cost!==best.get(key(q)))continue;
    if(++expanded&gt;maxStates)return fail("state-budget");</code></pre></td><td>Discard obsolete queue records whose cost no longer equals the best-known state. Increment expansion count only for current records; fail without a partial route when the cap is exceeded.</td></tr>
<tr><td><p>Lines 32–35</p><pre><code>    if(q.node===end){
      const edges=[];for(let p=q;p.prev;p=p.prev)edges.push(p.last);
      return {status:"candidate",objective,distanceMm:q.mm,estimatedMs:objective==="estimated-fastest"?q.ms:null,edges:edges.reverse(),expanded,transitions,peakQueued,discovered:best.size,scope:"mapped snapshot only; not legal or live route certification"};
    }</code></pre></td><td>The first popped destination is optimal under strictly positive integer weights and the selected objective. Follow predecessor records backwards and reverse them to recover ordered edge identities. Report counters for profiling; no live route certification.</td></tr>
<tr><td><p>Lines 36–38</p><pre><code>    for(const e of g.adj.get(q.node)??[]){
      if(++transitions&gt;maxTransitions)return fail("transition-budget");
      if(q.last!==null&amp;&amp;!g.turnAllowed(q.last,e.id))continue;</code></pre></td><td>Count every inspected outgoing transition, including forbidden turns, so high-degree nodes cannot bypass the work ceiling. The inherited restriction callback decides legal topological transitions.</td></tr>
<tr><td><p>Lines 39–41</p><pre><code>      if(!Number.isSafeInteger(e.mm)||e.mm&lt;=0||e.ms!==null&amp;&amp;(!Number.isSafeInteger(e.ms)||e.ms&lt;=0))return fail("invalid-edge-cost");
      const mm=q.mm+e.mm,ms=q.ms+(e.ms??0),cost=objective==="shortest"?mm:ms;
      if(![mm,ms,cost].every(Number.isSafeInteger))return fail("cost-overflow");</code></pre></td><td>Reject nonpositive/nonintegral edge costs and unsafe integer cumulative values. Distance in millimetres and model time in milliseconds remain exact within safe integer range.</td></tr>
<tr><td><p>Lines 42–46</p><pre><code>      const r={node:e.to,last:e.id,cost,mm,ms,prev:q,serial:serial++},k=key(r);
      if(cost&gt;=(best.get(k)??Infinity))continue;
      if(!best.has(k)&amp;&amp;best.size&gt;=maxDiscovered)return fail("discovery-budget");
      if(heap.length&gt;=maxQueued)return fail("queue-budget");
      best.set(k,cost);push(r);peakQueued=Math.max(peakQueued,heap.length);</code></pre></td><td>Relax only strictly improved incoming-edge states. Before insertion, enforce discovery and heap ceilings. The queue may hold stale entries, but their count is bounded and they are discarded on pop.</td></tr>
<tr><td><p>Lines 47–50</p><pre><code>    }
  }
  return fail("no-connection-in-snapshot");
}</code></pre></td><td>Exhausted search without a destination returns a structured unavailable reason; no synthetic line is supplied.</td></tr>
</tbody></table>

## tools/vedic/snapshot-routing-r04.test.mjs

<table><thead><tr><th>Exact source fragment</th><th>Engineering commentary</th></tr></thead><tbody>
<tr><td><p>Lines 1–6</p><pre><code>import {routeCandidate} from './snapshot-routing-r04.mjs';
function runTests(routeCandidate){
 let assertions=0,comparisons=0;
 const check=(condition,label)=&gt;{assertions++;if(!condition)throw Error(label)};
 const graph=(n,edges,turnAllowed=()=&gt;true)=&gt;{const active=new Set(Array.from({length:n},(_,i)=&gt;String(i))),adj=new Map();for(const e of edges){if(!adj.has(e.from))adj.set(e.from,[]);adj.get(e.from).push(e)}return {mode:"driving",issues:[],active,adj,edges,turnAllowed}};
 const edge=(id,from,to,mm=1,ms=1)=&gt;({id:String(id),from:String(from),to:String(to),mm,ms});</code></pre></td><td>Tests import the isolated derivative and construct directed graphs explicitly. The custom check counts executed checks and fails on the first mismatch.</td></tr>
<tr><td><p>Lines 7–9</p><pre><code> const g=graph(5,[edge(0,0,1,2,9),edge(1,0,2,3,1),edge(2,1,3,2,9),edge(3,2,3,3,1),edge(4,3,4,1,1)]);
 check(routeCandidate(g,"0","4").distanceMm===5,"shortest objective");
 check(routeCandidate(g,"0","4","estimated-fastest").estimatedMs===3,"time objective");</code></pre></td><td>A five-node fork distinguishes the shortest path from the fastest path, preventing accidental objective aliasing.</td></tr>
<tr><td><p>Lines 10–14</p><pre><code> check(routeCandidate(g,"0","4","shortest",{maxStates:1}).reason==="state-budget","expanded budget");
 check(routeCandidate(g,"0","4","shortest",{maxQueued:1}).reason==="queue-budget","queue budget");
 check(routeCandidate(g,"0","4","shortest",{maxDiscovered:1}).reason==="discovery-budget","discovery budget");
 check(routeCandidate(g,"0","4","shortest",{maxTransitions:1}).reason==="transition-budget","transition budget");
 check(routeCandidate(g,"0","4","shortest",{maxQueued:0}).reason==="invalid-budget","invalid budget");</code></pre></td><td>Each budget has a distinct forced-failure case; invalid zero budget is rejected before traversal.</td></tr>
<tr><td><p>Lines 15–19</p><pre><code> check(routeCandidate(graph(2,[edge(0,0,1,-1)]),"0","1").reason==="invalid-edge-cost","negative edge");
 check(routeCandidate(graph(3,[edge(0,0,1,Number.MAX_SAFE_INTEGER),edge(1,1,2,1)]),"0","2").reason==="cost-overflow","overflow");
 check(routeCandidate(graph(2,[edge(0,0,1,1,null)]),"0","1","estimated-fastest").reason==="unresolved-speed-model","unknown speed");
 check(routeCandidate(graph(3,[edge(0,0,1),edge(1,1,2)],()=&gt;false),"0","2").reason==="no-connection-in-snapshot","turn restriction");
 check(routeCandidate(g,"0","0").edges.length===0,"identical endpoints");</code></pre></td><td>Negative cost, overflow, missing speed and a prohibited turn are deliberately exercised. Identical endpoints yield a valid empty edge sequence at core level; provider rejects identical snapped endpoints separately.</td></tr>
<tr><td><p>Lines 20–21</p><pre><code> const fan=graph(1002,Array.from({length:1000},(_,i)=&gt;edge(i,0,i+1)));
 check(routeCandidate(fan,"0","1001","shortest",{maxQueued:16}).reason==="queue-budget","large fan-out refusal");</code></pre></td><td>A thousand-outgoing-edge synthetic graph verifies the queue ceiling even before meaningful expansion progress.</td></tr>
<tr><td><p>Lines 22–28</p><pre><code> let seed=123456789;
 const rand=()=&gt;{seed=(Math.imul(seed,1664525)+1013904223)&gt;&gt;&gt;0;return seed};
 for(let k=0;k&lt;60;k++){
   const n=7,es=[];for(let i=0;i&lt;n;i++)for(let j=0;j&lt;n;j++)if(i!==j&amp;&amp;rand()%3===0)es.push(edge(es.length,i,j,1+rand()%80,1+rand()%90));
   const gg=graph(n,es,(a,b)=&gt;(Number(a)*13+Number(b)*7+k)%5!==0);
   for(const objective of ["shortest","estimated-fastest"]){
     const w=e=&gt;objective==="shortest"?e.mm:e.ms;</code></pre></td><td>Fixed-seed pseudo-random directed graphs and deterministic turn restrictions create reproducible coverage. Two independent cost objectives run for every generated graph.</td></tr>
<tr><td><p>Lines 29–35</p><pre><code>     for(const start of gg.active){
       const d=es.map(e=&gt;e.from===start?w(e):Infinity);
       for(let pass=0;pass&lt;es.length;pass++){let changed=false;for(let i=0;i&lt;es.length;i++)if(Number.isFinite(d[i]))for(let j=0;j&lt;es.length;j++)if(es[i].to===es[j].from&amp;&amp;gg.turnAllowed(es[i].id,es[j].id)&amp;&amp;d[i]+w(es[j])&lt;d[j]){d[j]=d[i]+w(es[j]);changed=true}if(!changed)break}
       for(const end of gg.active){
         const expected=start===end?0:Math.min(Infinity,...d.filter((_,i)=&gt;es[i].to===end));
         const got=routeCandidate(gg,start,end,objective);comparisons++;
         check((got.status==="candidate"?(objective==="shortest"?got.distanceMm:got.estimatedMs):Infinity)===expected,"Bellman-Ford cost parity");</code></pre></td><td>Bellman-Ford uses incoming-edge states and scans edges rather than using the implementation heap. Every source/target pair is compared; unreachable is infinity, identical endpoint is zero.</td></tr>
<tr><td><p>Lines 36–39</p><pre><code>         if(got.status==="candidate"){
           let at=start,last=null,sum=0;for(const id of got.edges){const e=es[Number(id)];check(e.from===at,"edge chain");if(last!==null)check(gg.turnAllowed(last,id),"turn allowed");at=e.to;last=id;sum+=w(e);}
           check(at===end&amp;&amp;sum===expected,"route endpoint and cost");
           check(got.peakQueued&lt;=400000&amp;&amp;got.discovered&lt;=400000&amp;&amp;got.transitions&lt;=3200000,"reported budget");</code></pre></td><td>Each returned route is walked edge by edge to verify continuity, restriction compliance, exact cost, end identity and reported bounds.</td></tr>
<tr><td><p>Lines 40–47</p><pre><code>         }
       }
     }
   }
 }
 return {assertions,comparisons};
}
console.log(JSON.stringify(runTests(routeCandidate)));</code></pre></td><td>Results count 5,880 comparisons and 25,639 checks. The same test function was executed from exact committed readback with module imports explicitly injected in V8; Node module loading itself not exercised.</td></tr>
</tbody></table>

## tools/satnav/regional/vedic-snapshot-provider-r04.mjs

<table><thead><tr><th>Exact source fragment</th><th>Engineering commentary</th></tr></thead><tbody>
<tr><td><p>Lines 1–5</p><pre><code>// SPDX-License-Identifier: Apache-2.0
// KUIPER-R04 candidate: bounded-heap routing; not yet in a numbered composition.
// Explicit, bounded OSM pilot only. No GPS data leaves the browser.
import {buildRoutingGraph,routeCandidate} from '../../vedic/snapshot-routing-r04.mjs';
import {readVerifiedShard} from '../../vedic/regional-io.mjs';</code></pre></td><td>The only substantive provider change is its import of the derivative search. It is not registered in any composition. Regional I/O remains inherited.</td></tr>
<tr><td><p>Lines 6–11</p><pre><code>export const snapshot=Object.freeze({
 url:'https://raw.githubusercontent.com/Ventusltd/neural-link-between-agents/62b7eac15510397c2f1e4f79da3981fe82de68a9/SESSIONS/2026-12-02-SATNAV-ORIENT-20/FIXTURES/vedic-e02-osm-oxford/contents/topology.json',
 bytes:371462,sha256:'50372236298639e6f1d35c9059c755716614b5ddcfa4bd177837514e689ed7d6',
 bbox:Object.freeze([-1.2600,51.7510,-1.2580,51.7530]),date:'2026-12-03',
 attribution:'OpenStreetMap contributors · ODbL 1.0'
});</code></pre></td><td>Immutable fixture URL, length, digest, small Oxford bounding box, source date and ODbL attribution are retained. No claim of UK-wide coverage.</td></tr>
<tr><td><p>Lines 12–13</p><pre><code>const inside=p=&gt;Array.isArray(p)&amp;&amp;p.length===2&amp;&amp;p.every(Number.isFinite)&amp;&amp;p[0]&gt;=snapshot.bbox[0]&amp;&amp;p[0]&lt;=snapshot.bbox[2]&amp;&amp;p[1]&gt;=snapshot.bbox[1]&amp;&amp;p[1]&lt;=snapshot.bbox[3];
const point=n=&gt;[n.lon,n.lat];</code></pre></td><td>Coordinate validation uses longitude/latitude and inclusive bounds; conversion preserves GeoJSON ordering.</td></tr>
<tr><td><p>Lines 14–20</p><pre><code>export function selectNode(graph,at,maths){
 const hits=[];
 for(const id of graph.active){const n=graph.sourceVertices.get(id),p=point(n);if(!inside(p))continue;const d=maths.distanceKm(...at,...p)*1000;if(Number.isFinite(d)&amp;&amp;d&lt;=10)hits.push({id,p,d});}
 hits.sort((a,b)=&gt;a.d-b.d||a.id.localeCompare(b.id));
 // Distinct topological nodes at a similar distance are ambiguous; never invent connectors.
 return hits.length&amp;&amp;(!hits[1]||hits[1].d-hits[0].d&gt;3)?hits[0]:null;
}</code></pre></td><td>Select eligible original topological nodes within 10 metres and refuse ambiguous candidates within a 3-metre distance gap. No invented connector between a GPS fix and the graph.</td></tr>
<tr><td><p>Lines 21–24</p><pre><code>export function createSnapshotProvider({maths,fetcher=globalThis.fetch,subtle=globalThis.crypto?.subtle}={}){
 if(!maths||typeof fetcher!=='function'||!subtle)return null;
 // One graph at a time; mode change discards the prior decoded graph.
 let retained=null;</code></pre></td><td>Provider requires maths, fetcher and digest API. One retained graph is reused by mode; concurrent request/cache lifecycle was not modified and is a separate R06 concern.</td></tr>
<tr><td><p>Lines 25–30</p><pre><code> return async req=&gt;{
  const {mode,objective,origin,target,signal,requestId,revision}=req;
  const fail=reason=&gt;({terminal:true,reason});
  if(!inside(origin)||!inside(target))return fail('outside-oxford-snapshot');
  if(!['walking','driving'].includes(mode)||!['shortest','fastest'].includes(objective)||mode==='walking'&amp;&amp;objective!=='shortest')return fail('unsupported-objective');
  if(signal?.aborted)return fail('cancelled');</code></pre></td><td>Request identity and revision are carried through; outside coverage, unsupported combinations and cancelled requests return explicit terminal refusals.</td></tr>
<tr><td><p>Lines 31–39</p><pre><code>  let graph=retained?.mode===mode?retained.graph:null;
  if(!graph){
   const bytes=await readVerifiedShard(snapshot,{signal,subtle,fetcher:(url,opts)=&gt;fetcher(url,{...opts,referrerPolicy:'no-referrer',cache:'force-cache'})});
   if(signal?.aborted)return fail('cancelled');
   const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   graph=buildRoutingGraph(data,mode);
   if(signal?.aborted)return fail('cancelled');
   retained={mode,graph};
  }</code></pre></td><td>Digest-verified shard is decoded and compiled only if the required mode is not retained. Fetch does not send GPS coordinates; existing abort checks prevent retention after cancellation.</td></tr>
<tr><td><p>Lines 40–44</p><pre><code>  if(graph.issues.length)return fail('unresolved-topology');
  const from=selectNode(graph,origin,maths),to=selectNode(graph,target,maths);
  if(!from||!to||from.id===to.id)return fail('ambiguous-or-identical-snap');
  const result=routeCandidate(graph,from.id,to.id,objective==='fastest'?'estimated-fastest':'shortest',{maxStates:20000});
  if(result.status!=='candidate'||!result.edges.length||result.edges.length&gt;2000)return fail(result.reason??'empty-route');</code></pre></td><td>Reject unresolved topology or ambiguous snaps, use the bounded search with 20,000 expanded states, and reject empty or overlong route chains. New budget reasons propagate without fabricating a route.</td></tr>
<tr><td><p>Lines 45–48</p><pre><code>  const byId=new Map(graph.edges.map(e=&gt;[e.id,e]));
  let at=from.id,last=null;const coordinates=[from.p];
  for(const id of result.edges){const e=byId.get(id);if(!e||e.from!==at||(last!==null&amp;&amp;!graph.turnAllowed(last,id)))return fail('invalid-route-chain');at=e.to;last=id;const p=point(graph.sourceVertices.get(at));if(!inside(p))return fail('route-exits-pilot');coordinates.push(p);}
  if(at!==to.id||signal?.aborted)return fail('stale-or-invalid-endpoint');</code></pre></td><td>Revalidate edge chain, restrictions, bounds, target identity and cancellation after search. Graph lookup is linear to construct and constant-average per edge.</td></tr>
<tr><td><p>Lines 49–51</p><pre><code>  return {eligible:true,graphRevision:snapshot.sha256,requestId,revision,mode,objective,geometry:{type:'LineString',coordinates},distanceMm:result.distanceMm,estimatedMs:result.estimatedMs,accessVerified:false,objectiveVerified:false,liveTraffic:false,source:snapshot.attribution};
 };
}</code></pre></td><td>Successful response preserves provenance, request identity, geometry and distance/time. Explicit false flags avoid claiming legally verified access, objective certification or live traffic.</td></tr>
</tbody></table>

## tools/satnav/regional/vedic-snapshot-provider-r04.test.mjs

<table><thead><tr><th>Exact source fragment</th><th>Engineering commentary</th></tr></thead><tbody>
<tr><td><p>Lines 1–8</p><pre><code>import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createSnapshotProvider,snapshot} from './vedic-snapshot-provider-r04.mjs';
import * as maths from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import {buildRoutingGraph} from '../../vedic/snapshot-routing-r04.mjs';
import {readVerifiedShard} from '../../vedic/regional-io.mjs';
const raw=process.argv[2]?readFileSync(process.argv[2]):Buffer.from(await readVerifiedShard(snapshot,{subtle:webcrypto.subtle}));assert.equal(raw.length,snapshot.bytes);</code></pre></td><td>Node test imports exact pinned geodesy and new provider; accepts a local verified fixture or fetches the pinned shard. This test was authored and read back but not executed as a full provider test in this turn.</td></tr>
<tr><td><p>Lines 9–12</p><pre><code>let calls=0;
const p=createSnapshotProvider({maths,subtle:webcrypto.subtle,fetcher:async(url,opts)=&gt;{assert.equal(url,snapshot.url);assert.equal(opts.referrerPolicy,'no-referrer');assert.equal(opts.credentials,'omit');assert.equal(opts.body,undefined);calls++;return new Response(raw);}});
const make=(mode,origin,target,objective='shortest')=&gt;({mode,origin,target,objective,requestId:1,revision:2,signal:new AbortController().signal});
assert.equal((await p(make('walking',[0,0],[0,1]))).reason,'outside-oxford-snapshot');assert.equal(calls,0);</code></pre></td><td>Mock fetch asserts static snapshot URL, omitted credentials, no request body and no referrer. Out-of-region request must refuse before fetching.</td></tr>
<tr><td><p>Lines 13–18</p><pre><code>for(const mode of ['walking','driving']){
 const graph=buildRoutingGraph(JSON.parse(raw),mode);let successes=0;
 for(const e of graph.edges){const a=graph.sourceVertices.get(e.from),b=graph.sourceVertices.get(e.to),origin=[a.lon,a.lat],target=[b.lon,b.lat];const r=await p(make(mode,origin,target));if(r.eligible){assert.equal(r.accessVerified,false);assert.equal(r.graphRevision,snapshot.sha256);assert.equal(r.revision,2);assert.ok(r.geometry.coordinates.length&gt;=2);successes++;}}
 assert.ok(successes&gt;0,mode+' must produce a real snapshot route');console.log(mode,successes,'real snapshot edge journeys');
}
assert.equal(calls,2);</code></pre></td><td>For both modes, evaluate each eligible directed edge's endpoints and require at least one real snapshot route; check revision, provenance and geometry. Two fetches are expected across the mode switch.</td></tr>
<tr><td><p>Lines 19–21</p><pre><code>const corrupt=createSnapshotProvider({maths,subtle:webcrypto.subtle,fetcher:async()=&gt;new Response(new Uint8Array(raw.length))});
await assert.rejects(corrupt(make('walking',[-1.2582305,51.7527993],[-1.258093,51.7528296])),/digest mismatch/);
console.log('KUIPER-R04 VEDIC snapshot provider PASS; no claim of live access or full regional coverage');</code></pre></td><td>Corrupted bytes must fail digest verification. Test output explicitly denies broad geographic or live access assurance.</td></tr>
</tbody></table>

## tools/vedic/snapshot-routing-r04-fixture.test.mjs

<table><thead><tr><th>Exact source fragment</th><th>Engineering commentary</th></tr></thead><tbody>
<tr><td><p>Lines 1–9</p><pre><code>import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {buildRoutingGraph,routeCandidate as original} from './snapshot-routing.mjs';
import {routeCandidate as bounded} from './snapshot-routing-r04.mjs';
import {snapshot} from '../satnav/regional/vedic-snapshot-provider-r04.mjs';
const raw=process.argv[2]?readFileSync(process.argv[2]):Buffer.from(await (await fetch(snapshot.url,{credentials:'omit',referrerPolicy:'no-referrer'})).arrayBuffer());
assert.equal(raw.length,snapshot.bytes);
assert.equal(createHash('sha256').update(raw).digest('hex'),snapshot.sha256);</code></pre></td><td>Native Node reproduction imports both algorithms, reads the static fixture from disk or URL and verifies exact byte count and SHA-256 before parsing. The equivalent comparison was executed in V8 against independently retrieved exact bytes.</td></tr>
<tr><td><p>Lines 10–15</p><pre><code>const data=JSON.parse(raw),evidence=[];
for(const mode of ['walking','driving']){
 const graph=buildRoutingGraph(data,mode),nodes=[...graph.active],edgesById=new Map(graph.edges.map(e=&gt;[e.id,e]));
 for(const objective of mode==='walking'?['shortest']:['shortest','estimated-fastest']){
  let comparisons=0,mapped=0;
  const pairs=graph.edges.map(e=&gt;[e.from,e.to]);</code></pre></td><td>Construct inherited topology by mode, test shortest and estimated-fastest where applicable, and sample every directed edge plus a deterministic set of endpoint pairs.</td></tr>
<tr><td><p>Lines 16–24</p><pre><code>  for(let i=0;i&lt;Math.min(nodes.length,80);i++)pairs.push([nodes[i],nodes[(i*97+31)%nodes.length]]);
  for(const [start,end] of pairs){
   const a=original(graph,start,end,objective,{maxStates:20000}),b=bounded(graph,start,end,objective,{maxStates:20000});
   comparisons++;assert.equal(a.status,b.status);
   if(a.status==='candidate'){
    mapped++;assert.equal(a.distanceMm,b.distanceMm);assert.equal(a.estimatedMs,b.estimatedMs);assert.deepEqual(a.edges,b.edges);
    let at=start,last=null;
    for(const id of b.edges){const e=edgesById.get(id);assert.equal(e.from,at);if(last!==null)assert.ok(graph.turnAllowed(last,id));at=e.to;last=id;}
    assert.equal(at,end);</code></pre></td><td>Compare status, distance, estimated time, exact edge sequence or refusal reason. Validate edge continuity and restriction callback for every returned route.</td></tr>
<tr><td><p>Lines 25–30</p><pre><code>   }else assert.equal(a.reason,b.reason);
  }
  evidence.push({mode,objective,nodes:nodes.length,edges:graph.edges.length,comparisons,mapped});
 }
}
console.log(JSON.stringify(evidence));</code></pre></td><td>Emit comparison counts and mapped counts by mode/objective. Verified results: 225 walking shortest comparisons (187 mapped); 51 driving shortest (39 mapped); 51 driving estimated-fastest (39 mapped).</td></tr>
</tbody></table>

Signed ChatGPT — GPT-6.2, reinforcement R04. Authority: The Course of Time.
