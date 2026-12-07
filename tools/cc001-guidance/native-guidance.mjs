// CC-001: Native SatNav provider/presentation seam, not another router or UI.
// Reuse the native recovery, arrival, maths and inherited PR80 junction algorithm.
import {createRecovery} from "../satnav/line/orient16-recovery-safe.mjs";
import {createArrival} from "../satnav/orientation/orient17a-v9212-navigation.mjs";
import {junctionInstructions} from "./junction-instructions.mjs";

const point=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90;
const fail=reason=>({status:"unavailable",reason});
const sameLine=(a,b)=>a?.type==="LineString"&&b?.type==="LineString"&&
 Array.isArray(a.coordinates)&&Array.isArray(b.coordinates)&&a.coordinates.length===b.coordinates.length&&
 a.coordinates.every((p,i)=>p[0]===b.coordinates[i][0]&&p[1]===b.coordinates[i][1]);

// Historical diagnostic helper for the original source replay only. Native assembly
// must prefer A05 prepareAdmittedRoute (coverage-filtered graph, exact cost).
// Result retains compact route geometry and manoeuvres, never graph objects.
export function compactGuidance(graph,result,start,end,maths,{maxEdges=2000}={}){
 if(graph?.issues?.length||result?.status!=="candidate"||!Number.isSafeInteger(result.distanceMm)||result.distanceMm<=0||!Array.isArray(result.edges)||!result.edges.length||result.edges.length>maxEdges)
   return fail(result?.reason??"route-edge-budget");
 const byId=new Map(graph.edges.map(e=>[e.id,e]));
 const coordinates=[];let at=start,last=null;
 const node=id=>{const n=graph.sourceVertices.get(id);return n?[n.lon,n.lat]:null;};
 const first=node(at);if(!point(first))return fail("invalid-origin-node");coordinates.push(first);
 for(const id of result.edges){
   const e=byId.get(id);
   if(!e||e.from!==at||(last!==null&&!graph.turnAllowed(last,id)))return fail("invalid-route-chain");
   const p=node(e.to);if(!point(p))return fail("invalid-route-coordinate");
   coordinates.push(p);at=e.to;last=id;
 }
 if(at!==end)return fail("invalid-destination-node");
 const turns=junctionInstructions(graph,result.edges,maths);
 if(turns.status!=="candidate")return fail("junction-instructions:"+turns.reason);
 return {status:"candidate",distanceMm:result.distanceMm,expanded:result.expanded,
   geometry:{type:"LineString",coordinates},maneuvers:turns.maneuvers,guidanceTotalMm:turns.totalMm};
}

function validCompact(r){
 const coords=r?.geometry?.coordinates;
 if(r?.geometry?.type!=="LineString"||!Array.isArray(coords)||coords.length<2||coords.length>2001||
    !coords.every(point)||!Number.isSafeInteger(r.distanceMm)||r.distanceMm<=0||!Number.isSafeInteger(r.guidanceTotalMm)||r.guidanceTotalMm<=0||
    !Array.isArray(r.maneuvers))return false;
 let previous=0,mm=0;
 for(const m of r.maneuvers){
   if(!Number.isSafeInteger(m.index)||m.index<=previous||m.index>=coords.length-1||
     !["Turn left","Turn right"].includes(m.instruction)||!Number.isSafeInteger(m.distanceFromStartMm)||
     m.distanceFromStartMm<=mm||m.distanceFromStartMm>=r.guidanceTotalMm)return false;
   previous=m.index;mm=m.distanceFromStartMm;
 }
 return true;
}

// resolve() owns A03/A04/A05/A06 data admission/graph work, including snapping.
// It must explicitly return geographically complete coverage, a trusted revision,
// and the compact result produced inside the inherited graph lease.
export function createWalkingProvider({resolve}={}){
 if(typeof resolve!=="function")throw Error("verified route resolver required");
 return async req=>{
   if(req?.mode!=="walking"||req.objective!=="shortest"||!point(req.origin)||!point(req.target))
     return {terminal:true,reason:"unsupported-journey"};
   if(req.signal?.aborted)return {terminal:true,reason:"cancelled"};
   const r=await resolve(req);
   if(req.signal?.aborted)return {terminal:true,reason:"cancelled"};
   if(r?.status==="unavailable"&&["incomplete-admission","pending","deferred","coverage-unavailable","resource-budget"].includes(r.reason))
     return {terminal:false,reason:r.reason};
   // A05 canonical compact route carries display geodesy and solver cost separately.
   // A06 attaches independent authenticated coverage and source attribution; do not
   // promote an eligible flag alone, diagnostic result, or foreign request.
   const canonical=r?.distanceBasis==="inherited-junction-geodesy";
   if(canonical&&(r.eligible!==true||r.graphRevision!==r.coverage?.revision||
       r.requestId!==req.requestId||r.revision!==req.revision||r.mode!==req.mode||r.objective!==req.objective||
       !Number.isSafeInteger(r.solverDistanceMm)||r.solverDistanceMm<=0))
     return {terminal:true,reason:"compact-route-correlation-or-cost"};
   const route=canonical?{...r,guidanceTotalMm:r.distanceMm}:r;
   if(r?.status!=="candidate"||r.coverage?.complete!==true||!validCompact(route)||
      typeof r.coverage.revision!=="string"||!r.coverage.revision||
      typeof r.source!=="string"||!r.source.includes("OpenStreetMap"))
     return {terminal:true,reason:r?.reason??"unverified-route-coverage-or-guidance"};
   return {eligible:true,graphRevision:r.coverage.revision,requestId:req.requestId,revision:req.revision,
     mode:req.mode,objective:req.objective,geometry:route.geometry,maneuvers:route.maneuvers,
     guidanceTotalMm:route.guidanceTotalMm,distanceMm:route.guidanceTotalMm,
     solverDistanceMm:canonical?r.solverDistanceMm:r.distanceMm,distanceBasis:"inherited-junction-geodesy",
     accessVerified:false,objectiveVerified:false,liveTraffic:false,source:r.source};
 };
}

const nextTurn=(route,index,remaining,accuracy)=>{
 const progress=Math.max(0,route.guidanceTotalMm/1000-remaining);
 const m=route.maneuvers.find(m=>m.index>index||
   progress<=m.distanceFromStartMm/1000+Math.max(5,accuracy)+1);
 return m?{label:m.instruction,index:m.index,distanceM:Math.max(0,m.distanceFromStartMm/1000-progress)}:
   {label:"Follow route",index:route.geometry.coordinates.length-1,distanceM:null};
};

// Drop-in extension around the existing recovery controller. No extra GPS
// subscription, network service, map, routing engine, timer or position solver.
export function createNativeWalkingGuidance({maths,provider,clock=Date.now,...recoveryOptions}){
 if(typeof provider!=="function"||!maths?.distanceKm)throw Error("native walking dependencies required");
 const arrival=createArrival();
 let epoch=0,route=null,fix=null,turn=null,pending=null,last=-Infinity,arrived=false,startedAt=null;
 function clear(){epoch++;route=null;turn=null;pending=null;last=-Infinity;arrived=false;arrival.reset();}
 const wrapped=async req=>{
   const key=epoch,r=await provider(req);
   if(key!==epoch||req.signal?.aborted)return {terminal:true,reason:"superseded"};
   if(r?.eligible===true&&req.mode==="walking"){
     if(!validCompact(r)||r.requestId!==req.requestId||r.revision!==req.revision||
        r.mode!==req.mode||r.objective!==req.objective)return {terminal:true,reason:"invalid-guidance"};
     route={...structuredClone(r),identity:JSON.stringify([key,req.revision,req.requestId])};
     turn=null;pending=null;last=-Infinity;arrived=false;arrival.reset();
   }
   return r;
 };
 const core=createRecovery({maths,provider:wrapped,clock,...recoveryOptions});
 function present(s){
   const p=s.instruction, t=clock();
   if(s.mode!=="walking"||s.status!=="tracking"||p?.kind!=="route"||!route||
      p.graphRevision!==route.graphRevision||!sameLine(s.geometry,route.geometry)||
      !Number.isFinite(p.remainingM)||p.remainingM<0||!Number.isSafeInteger(p.segmentIndex)||p.segmentIndex<0||p.segmentIndex>=route.geometry.coordinates.length-1||!fix||
      !Number.isFinite(fix.timestampMs)||fix.timestampMs>t||t-fix.timestampMs>8000||
      !Number.isFinite(fix.accuracyM)||fix.accuracyM<=0||fix.accuracyM>15){
     pending=null;arrived=false;arrival.reset();return {...s,nextInstruction:null,distanceToTurnM:null,arrived:false};
   }
   const candidate=nextTurn(route,p.segmentIndex,p.remainingM,fix.accuracyM);
   if(!turn)turn=candidate;
   if(fix.timestampMs>last){
     last=fix.timestampMs;
     if(candidate.index===turn.index&&candidate.label===turn.label){turn=candidate;pending=null;}
     else if(pending?.index===candidate.index&&pending.label===candidate.label){turn=candidate;pending=null;}
     else pending=candidate;
   }
   const distanceM=Math.max(p.remainingM,maths.distanceKm(fix.longitude,fix.latitude,...s.target)*1000);
   if(startedAt!==null&&fix.timestampMs>=startedAt&&
      arrival.observe({fix,metrics:{distanceM},key:route.identity,now:t}))arrived=true;
   if(arrived)return {...s,nextInstruction:null,distanceToTurnM:null,arrived:true,source:route.source};
   return {...s,nextInstruction:turn.label,distanceToTurnM:turn.index===candidate.index?candidate.distanceM:null,
     arrived:false,source:route.source};
 }
 return {
   setJourney(j){clear();startedAt=null;return present(core.setJourney(j));},
   start(){if(startedAt===null)startedAt=clock();return present(core.start());},
   stop(){clear();startedAt=null;return present(core.stop());},
   network(v){if(!v)clear();return present(core.network(v));},
   pause(){return present(core.pause());},resume(){return present(core.resume());},
   ingest(f){const t=clock();if(Number.isFinite(f?.timestampMs)&&f.timestampMs<=t&&
     (!fix||f.timestampMs>fix.timestampMs))fix={...f};return present(core.ingest(f));},
   tick(){return present(core.tick());},snapshot(){return present(core.snapshot());}
 };
}

const distance=m=>m<1000?Math.round(m)+" m":(m/1000).toFixed(2)+" km";
export function formatWalkingInstruction(s){
 if(s?.arrived===true&&s.status==="tracking"&&s.instruction?.kind==="route")return "Arrived — verify position and access";
 if(s?.status!=="tracking"||s.instruction?.kind!=="route"||!s.nextInstruction)return null;
 const parts=[s.nextInstruction];
 if(Number.isFinite(s.distanceToTurnM))parts.push("in "+distance(s.distanceToTurnM));
 if(Number.isFinite(s.instruction.remainingM))parts.push(distance(s.instruction.remainingM)+" remaining");
 return parts.join(" · ");
}
