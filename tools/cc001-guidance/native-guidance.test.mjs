import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoutingGraph,routeCandidate} from '../vedic/snapshot-routing.mjs';
import {compactGuidance,createWalkingProvider,createNativeWalkingGuidance,formatWalkingInstruction} from './native-guidance.mjs';
import * as maths from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
const p=[[-.3,51.51],[-.299,51.51],[-.299,51.5106],[-.298,51.5106],[-.298,51.51],[-.299,51.5112]];
const src={nodes:p.map(([lon,lat],i)=>({id:String(i+1),lon,lat})),ways:[['1','2'],['2','3'],['3','4'],['2','5'],['3','6']].map((nodes,i)=>({id:String(10+i),nodes,tags:{highway:'residential'}})),relations:[]};
const graph=buildRoutingGraph(src,'walking');
const raw=routeCandidate(graph,'1','4');
const compact=compactGuidance(graph,raw,'1','4',maths);
const accepted={...compact,coverage:{complete:true,revision:'fixture-r1'},source:'OpenStreetMap contributors · ODbL 1.0 (controlled fixture)'};
const req={mode:'walking',objective:'shortest',origin:p[0],target:p[3],requestId:2,revision:1};
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('inherited graph produces compact real junction instructions, not a second solver',()=>{
 assert.equal(compact.status,'candidate');assert.equal(compact.geometry.coordinates.length,4);
 assert.deepEqual(compact.maneuvers.map(m=>m.instruction),['Turn left','Turn right']);
 assert.equal('graph' in compact,false);assert.equal('edges' in compact,false);
 assert.equal(compactGuidance(graph,{...raw,edges:[...raw.edges].reverse()},'1','4',maths).status,'unavailable');
 assert.equal(compactGuidance(graph,raw,'1','4',maths,{maxEdges:2}).status,'unavailable');
});
test('native provider keeps request identity and rejects partial, malformed and diagnostic coverage',async()=>{
 const valid=await createWalkingProvider({resolve:async()=>accepted})(req);
 assert.equal(valid.eligible,true);assert.equal(valid.requestId,2);assert.equal(valid.revision,1);
 for(const r of [{...accepted,coverage:{complete:false,revision:'x'}},{...accepted,status:'diagnostic-candidate'}, {...accepted,maneuvers:[{index:1,instruction:'Turn left',distanceFromStartMm:0}]}]){
   assert.notEqual((await createWalkingProvider({resolve:async()=>r})(req)).eligible,true);
 }
 const pending=await createWalkingProvider({resolve:async()=>({status:'unavailable',reason:'incomplete-admission'})})(req);
 assert.equal(pending.terminal,false);
 const abort=new AbortController();abort.abort();
 assert.equal((await createWalkingProvider({resolve:async()=>{throw Error('must not run');}})({...req,signal:abort.signal})).reason,'cancelled');
});
test('existing native recovery tracks turns, distance and multi-fix arrival on one supplied GPS stream',async()=>{
 let now=100000;const provider=createWalkingProvider({resolve:async()=>accepted});
 const nav=createNativeWalkingGuidance({maths,provider,clock:()=>now});
 const fix=(at,t=now)=>({longitude:at[0],latitude:at[1],accuracyM:2,timestampMs:t});
 nav.setJourney({mode:'walking',target:p[3]});nav.start();nav.ingest(fix(p[0]));await flush();
 let state=nav.tick();assert.equal(state.status,'tracking');assert.equal(state.nextInstruction,'Turn left');
 assert.match(formatWalkingInstruction(state),/Turn left.*remaining/);
 let previous=state.instruction.remainingM,arrivalCount=0,labels=new Set([state.nextInstruction]);
 for(let leg=0;leg<3;leg++){
   const a=p[leg],b=p[leg+1],steps=Math.ceil(maths.distanceKm(...a,...b)*1000/2);
   for(let k=1;k<=steps;k++){
     now+=1000;const x=[a[0]+(b[0]-a[0])*k/steps,a[1]+(b[1]-a[1])*k/steps];
     state=nav.ingest(fix(x));assert.equal(state.status,'tracking');
     assert.ok(state.instruction.remainingM<=previous+.001);previous=state.instruction.remainingM;
     if(state.nextInstruction)labels.add(state.nextInstruction);
     if(state.arrived)arrivalCount++;
   }
 }
 assert.ok(labels.has('Turn right'));assert.ok(labels.has('Follow route'));assert.ok(arrivalCount>0);
 assert.equal(state.arrived,true);assert.match(formatWalkingInstruction(state),/^Arrived/);
 nav.network(false);state=nav.snapshot();assert.equal(state.status,'offline');assert.equal(state.arrived,false);assert.equal(formatWalkingInstruction(state),null);
 nav.stop();assert.equal(nav.snapshot().status,'stopped');
});
test('single near-destination sample and repeated render cannot confirm arrival',async()=>{
 let now=100000;const nav=createNativeWalkingGuidance({maths,provider:createWalkingProvider({resolve:async()=>accepted}),clock:()=>now});
 nav.setJourney({mode:'walking',target:p[3]});nav.start();nav.ingest({longitude:p[0][0],latitude:p[0][1],accuracyM:2,timestampMs:now});await flush();
 const end=p[3];now+=1000;const f={longitude:end[0],latitude:end[1],accuracyM:2,timestampMs:now};
 assert.equal(nav.ingest(f).arrived,false);for(let i=0;i<5;i++)assert.equal(nav.tick().arrived,false);
});
test('superseded provider cannot expose stale guidance; manual mode remains inherited',async()=>{
 let now=100000,finish;const nav=createNativeWalkingGuidance({maths,provider:()=>new Promise(resolve=>{finish=resolve;}),clock:()=>now});
 nav.setJourney({mode:'walking',target:p[3]});nav.start();nav.ingest({longitude:p[0][0],latitude:p[0][1],accuracyM:2,timestampMs:now});await flush();
 nav.stop();finish({eligible:true,graphRevision:'fixture-r1',requestId:1,revision:1,mode:'walking',objective:'shortest',...compact});await flush();assert.equal(nav.tick().status,'stopped');
 nav.setJourney({mode:'direct',target:p[3]});nav.start();now+=1000;const s=nav.ingest({longitude:p[0][0],latitude:p[0][1],accuracyM:2,timestampMs:now});assert.equal(s.status,'manual');assert.equal(s.instruction.kind,'direct');assert.equal(formatWalkingInstruction(s),null);
});

test('invalid solver distances and inconsistent direct arrival cannot be presented',async()=>{
 for(const distanceMm of [NaN,-1,0,undefined,Infinity,Number.MAX_SAFE_INTEGER+1]){
   const r=await createWalkingProvider({resolve:async()=>({...accepted,distanceMm})})(req);
   assert.notEqual(r.eligible,true);
 }
 assert.equal(formatWalkingInstruction({status:'tracking',instruction:{kind:'direct'},arrived:true}),null);
});

test('canonical junction distance and inherited follower agree within per-segment rounding',async()=>{
 const {createRouteFollower}=await import('../satnav/line/route-follower.mjs');
 const follower=createRouteFollower(compact.geometry,maths);
 const fixes=compact.geometry.coordinates.map(([longitude,latitude])=>follower({longitude,latitude,accuracyM:2,timestampMs:100000},100000));
 const tolerance=(compact.geometry.coordinates.length-1)*0.5+1e-6;
 assert.ok(Math.abs(fixes[0].remainingM*1000-compact.guidanceTotalMm)<=tolerance);
 for(const m of compact.maneuvers)assert.ok(Math.abs(fixes[m.index].remainingM*1000-m.remainingMm)<=tolerance);
 assert.equal(fixes.at(-1).remainingM,0);
 assert.ok(fixes.every((v,i)=>!i||v.remainingM<fixes[i-1].remainingM));
});

test('A05 canonical compact result preserves display basis and rejects foreign navigation request',async()=>{
 const canonical={...accepted,eligible:true,graphRevision:accepted.coverage.revision,
   requestId:req.requestId,revision:req.revision,mode:req.mode,objective:req.objective,
   distanceBasis:'inherited-junction-geodesy',distanceMm:compact.guidanceTotalMm,
   solverDistanceMm:compact.distanceMm};
 delete canonical.guidanceTotalMm;
 const provider=createWalkingProvider({resolve:async()=>canonical});
 const result=await provider(req);assert.equal(result.eligible,true);
 assert.equal(result.distanceMm,compact.guidanceTotalMm);
 assert.equal(result.solverDistanceMm,compact.distanceMm);
 assert.equal(result.guidanceTotalMm,compact.guidanceTotalMm);
 assert.equal((await provider({...req,requestId:req.requestId+1})).eligible,undefined);
 for(const bad of [{...canonical,coverage:{complete:false,revision:canonical.graphRevision}},
   {...canonical,graphRevision:'foreign'},{...canonical,solverDistanceMm:-1}]){
   assert.notEqual((await createWalkingProvider({resolve:async()=>bad})(req)).eligible,true);
 }
});
