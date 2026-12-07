// CC-001: shared demand policy for large procedural GridAtlas layers.
 // Candidate only; no map, GPS watch, DuckDB instance or live composition change.
import {tileCover,tileIdentity} from "../tools/vedic/regional-core.mjs";
import {createShardSession} from "../tools/vedic/regional-io.mjs";

export const DEFAULT_POLICY=Object.freeze({
  pitch:2048, radius:10000, corridorRadius:1024,
  maxBytes:24*1024*1024,maxEntries:16,maxConcurrent:2
});
const keyOf=(i,j)=>i+"/"+j;
const distance=(p,t)=>{
  const dx=Math.max(t.e0-p[0],0,p[0]-t.e0-t.size);
  const dy=Math.max(t.n0-p[1],0,p[1]-t.n0-t.size);
  return Math.hypot(dx,dy);
};
const mmPoint=p=>{
  if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))throw RangeError("projected point required");
  return p.map(x=>Math.round(x*1000)/1000);
};

// Catalogue entries have i,j,url,bytes,sha256. Caller authenticates the
// immutable manifest and supplies a bounded upcoming route, not the entire trip.
export function planDemand({center,upcoming=[],catalogue,dataset,revision,representation,
  crs="EPSG:27700",policy={}}){
  const p={...DEFAULT_POLICY,...policy};
  if(![p.maxBytes,p.maxEntries,p.maxConcurrent].every(v=>Number.isSafeInteger(v)&&v>0)
    ||!Number.isFinite(p.pitch)||p.pitch<=0||!Number.isFinite(p.radius)||p.radius<0
    ||!Number.isFinite(p.corridorRadius)||p.corridorRadius<0)throw RangeError("policy");
  const c=mmPoint(center);
  const local=tileCover([c],{pitch:p.pitch,radius:p.radius});
  const route=upcoming.length?tileCover([c,...upcoming.map(mmPoint)],
    {pitch:p.pitch,radius:p.corridorRadius}):[];
  const map=new Map();
  for(const t of [...local,...route])map.set(keyOf(t.i,t.j),t);
  const routeKeys=new Set(route.map(t=>keyOf(t.i,t.j)));
  const sorted=[...map.values()].sort((a,b)=>
    Number(!routeKeys.has(keyOf(a.i,a.j)))-Number(!routeKeys.has(keyOf(b.i,b.j)))
    ||distance(c,a)-distance(c,b)||a.j-b.j||a.i-b.i);
  const entries=new Map();
  for(const e of catalogue){
    if(!Number.isSafeInteger(e.i)||!Number.isSafeInteger(e.j))throw RangeError("catalogue coordinates");
    const k=keyOf(e.i,e.j);
    if(entries.has(k))throw Error("duplicate catalogue tile");
    entries.set(k,e);
  }
  const desired=[],missing=[],deferred=[],missingKeys=[],deferredKeys=[],empty=[],known=[];
  const identityFor=(i,j)=>tileIdentity({dataset,revision,crs,pitch:p.pitch,origin:[0,0],i,j,representation});
  let reserved=0;
  for(const t of sorted){
    const k=keyOf(t.i,t.j),e=entries.get(k),key=identityFor(t.i,t.j);
    if(!e){missing.push(k);missingKeys.push(key);continue;}
    if(e.state==="empty"){
      if(e.coverageVerified!==true||typeof e.coverageEvidence!=="string"||!e.coverageEvidence.trim()
        ||typeof e.sourceSha256!=="string"||!/^[0-9a-f]{64}$/.test(e.sourceSha256)
        ||e.bytes!==undefined||e.url!==undefined||e.sha256!==undefined)throw Error("unverified empty coverage");
      const item={key,state:"empty",coverageEvidence:e.coverageEvidence,sourceSha256:e.sourceSha256};
      known.push(item);empty.push(item);continue;
    }
    if(e.state!==undefined&&e.state!=="data")throw Error("unsupported catalogue state");
    if(!Number.isSafeInteger(e.bytes)||e.bytes<1||!/^[0-9a-f]{64}$/.test(e.sha256))throw Error("invalid catalogue integrity");
    const u=new URL(e.url);
    if(u.protocol!=="https:"||u.username||u.password)throw Error("HTTPS shard required");
    const item={key,url:e.url,bytes:e.bytes,sha256:e.sha256};
    known.push(item);
    const peak=e.bytes*3+65536; // same raw admission estimate as VEDIC
    if(!Number.isSafeInteger(peak)||reserved+peak>p.maxBytes||desired.length>=p.maxEntries){
      deferred.push(k);deferredKeys.push(key);continue;
    }
    reserved+=peak;
    desired.push(item);
  }
  return {desired,missing,deferred,missingKeys,deferredKeys,empty,known,requested:sorted.length,reservedRawEstimate:reserved,
    complete:missing.length===0&&deferred.length===0};
}

// One session per coordinated workload. Do not instantiate one for every
// checkbox: share across layer views. Global aggregation of multiple sessions
// and decoded/render memory accounting must be engineered before deployment.
export function createBrowserMemory({policy={},fetcher,subtle}={}){
  const p={...DEFAULT_POLICY,...policy};
  const session=createShardSession({...p,fetcher,subtle});
  let signature=null,closed=false;
  return {
    update(input){
      if(closed)throw Error("memory session closed");
      const plan=planDemand({...input,policy:p});
      const next=JSON.stringify(plan.desired);
      if(next!==signature){session.setDesired(plan.desired);signature=next;}
      return plan;
    },
    borrow:session.borrow,
    idle:session.idle,
    snapshot:session.snapshot,
    async close(){closed=true;signature=null;return session.close();}
  };
}

/** One coordinator for multiple layer consumers, sharing the inherited transport.
 * Priorities are caller-supplied integers (higher first). A plan is admission,
 * never proof of verified or decoded graph coverage. */
export function createPageMemory({policy={},fetcher,subtle,auxiliaryMaxBytes=0}={}){
  if(!Number.isSafeInteger(auxiliaryMaxBytes)||auxiliaryMaxBytes<0)throw RangeError("auxiliary budget");
  const leases=new Map();let auxiliaryBytes=0,peakAuxiliaryBytes=0;
  function reserveAuxiliary(id,{bytes,kind}){
    open();
    if(!demands.has(id)||!Number.isSafeInteger(bytes)||bytes<=0||
      typeof kind!=="string"||!kind.trim())throw Error("invalid auxiliary reservation");
    if(bytes>auxiliaryMaxBytes-auxiliaryBytes)return null;
    const token=Symbol(kind);
    leases.set(token,{id,bytes,kind});auxiliaryBytes+=bytes;
    peakAuxiliaryBytes=Math.max(peakAuxiliaryBytes,auxiliaryBytes);
    let released=false;
    return Object.freeze({bytes,kind,release(){
      if(released)return false;
      released=true;leases.delete(token);auxiliaryBytes-=bytes;return true;
    }});
  }
  const p={...DEFAULT_POLICY,...policy};
  const session=createShardSession({...p,fetcher,subtle});
  let demands=new Map(),admitted=new Map(),signature=null,closed=false;
  const open=()=>{if(closed)throw Error("memory authority closed");};
  function reconcile(next){
    const ordered=[...next.entries()].sort((a,b)=>b[1].priority-a[1].priority ||
      (a[0]<b[0]?-1:a[0]>b[0]?1:0));
    const candidates=new Map(),identities=new Map();
    for(const [,d] of ordered)for(const entry of d.plan.known){
      const prior=identities.get(entry.key);
      if(prior&&(prior.state!==entry.state||prior.sha256!==entry.sha256||prior.bytes!==entry.bytes||
        prior.sourceSha256!==entry.sourceSha256||prior.coverageEvidence!==entry.coverageEvidence))
        throw Error("conflicting immutable partition identity");
      if(!prior)identities.set(entry.key,entry);
    }
    for(const [,d] of ordered)for(const entry of d.plan.desired){
      if(!candidates.has(entry.key))candidates.set(entry.key,entry);
    }
    const chosen=new Map();let peak=0;
    for(const [key,e] of candidates){
      const cost=e.bytes*3+65536;
      if(chosen.size>=p.maxEntries||peak+cost>p.maxBytes)continue;
      chosen.set(key,e);peak+=cost;
    }
    const entries=[...chosen.values()];
    const nextSignature=JSON.stringify(entries);
    if(nextSignature!==signature){session.setDesired(entries);signature=nextSignature;}
    demands=next;admitted=chosen;
  }
  function status(id){
    open();const demand=demands.get(id);
    if(!demand)throw Error("unknown consumer");
    const failed=new Set(session.snapshot().failed.map(([key])=>JSON.parse(key)[0]));
    const ready=[],pending=[],rejected=[],deferred=[...demand.plan.deferredKeys],empty=demand.plan.empty.map(e=>e.key);
    for(const e of demand.plan.desired){
      if(!admitted.has(e.key)){deferred.push(e.key);continue;}
      if(failed.has(e.key)){rejected.push(e.key);continue;}
      if(session.borrow(e.key,()=>{}))ready.push(e.key);else pending.push(e.key);
    }
    const missing=[...demand.plan.missingKeys];
    return {ready,empty,pending,failed:rejected,deferred,missing,
      complete:missing.length+deferred.length+pending.length+rejected.length===0};
  }
  return {
    updateDemand(id,input,priority=0){
      open();if(typeof id!=="string"||!id||!Number.isSafeInteger(priority))throw Error("consumer identity or priority");
      const next=new Map(demands);
      next.set(id,{priority,plan:planDemand({...input,policy:p})});
      reconcile(next);return status(id);
    },
    removeDemand(id){open();const next=new Map(demands);next.delete(id);reconcile(next);},
    status,
    reserveAuxiliary,
    borrow(id,key,fn){open();if(!demands.get(id)?.plan.desired.some(e=>e.key===key)||!admitted.has(key))return false;
      return session.borrow(key,fn);},
    retry(){open();session.setDesired([...admitted.values()]);},
    idle:session.idle,
    snapshot(){return {...session.snapshot(),consumers:demands.size,admitted:admitted.size,
      auxiliaryBytes,peakAuxiliaryBytes,auxiliaryMaxBytes,auxiliaryLeases:leases.size,
      admissionEstimate:[...admitted.values()].reduce((n,e)=>n+e.bytes*3+65536,0)};},
    async close(){closed=true;demands.clear();admitted.clear();await session.close();return this.snapshot();}
  };
}

/** A03 receipt adapter, not a manifest authenticator or coverage oracle.
 * Caller MUST authenticate the immutable catalogue before calling. A candidate
 * receipt is not evidence of public delivery; supply separately verified URL.
 * Empty requires a synchronous, independent coverage verifier. No zero bytes
 * or invented payload are submitted to the inherited shard transport. */
export function adaptPublicationReceipt(receipt,{url,verifyEmpty}={}){
  if(!receipt||receipt.crs!=="EPSG:27700"||receipt.pitch_m!==2048||
    JSON.stringify(receipt.origin)!=="[0,0]"||
    !Number.isSafeInteger(receipt.tile_i)||!Number.isSafeInteger(receipt.tile_j))
    throw Error("unsupported publication grid");
  const i=receipt.tile_i,j=receipt.tile_j;
  if(JSON.stringify(receipt.bounds_projected)!==JSON.stringify([i*2048,j*2048,(i+1)*2048,(j+1)*2048]))
    throw Error("publication bounds mismatch");
  if(![receipt.dataset,receipt.revision,receipt.source_timestamp,receipt.attribution,receipt.licence]
    .every(v=>typeof v==="string"&&v.trim())||
    typeof receipt.source_sha256!=="string"||!/^[0-9a-f]{64}$/.test(receipt.source_sha256))
    throw Error("missing provenance");
  const counts=receipt.counts;
  if(!counts||Object.keys(counts).sort().join(",")!=="nodes,relations,ways"||
    !Object.values(counts).every(v=>Number.isSafeInteger(v)&&v>=0))throw Error("invalid record counts");
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  if(!Number.isSafeInteger(total))throw Error("record count overflow");
  const identity={dataset:receipt.dataset,revision:receipt.revision,crs:receipt.crs,representation:"parquet"};
  if(receipt.status==="verified-empty"){
    if(total!==0||receipt.parquet!==null||typeof receipt.coverage_evidence!=="string"||
      !receipt.coverage_evidence.trim()||typeof verifyEmpty!=="function"||verifyEmpty(receipt)!==true)
      throw Error("empty coverage not independently verified");
    return {...identity,entry:{i,j,state:"empty",coverageVerified:true,
      coverageEvidence:receipt.coverage_evidence,sourceSha256:receipt.source_sha256}};
  }
  const p=receipt.parquet;
  if(receipt.status!=="published-candidate"||!p||total===0||p.rows!==total||
    p.tile_i!==i||p.tile_j!==j||p.duckdb!=="1.3.2"||p.compression!=="ZSTD"||
    !Number.isSafeInteger(p.bytes)||p.bytes<1||
    typeof p.sha256!=="string"||!/^[0-9a-f]{64}$/.test(p.sha256)||
    typeof p.source_sha256!=="string"||!/^[0-9a-f]{64}$/.test(p.source_sha256)||
    typeof url!=="string")throw Error("invalid publication or missing verified URL");
  const endpoint=new URL(url);
  if(endpoint.protocol!=="https:"||endpoint.username||endpoint.password)throw Error("HTTPS shard required");
  return {...identity,entry:{i,j,url,bytes:p.bytes,sha256:p.sha256}};
}
