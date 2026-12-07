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
  const desired=[],missing=[],deferred=[];
  let reserved=0;
  for(const t of sorted){
    const k=keyOf(t.i,t.j),e=entries.get(k);
    if(!e){missing.push(k);continue;}
    if(!Number.isSafeInteger(e.bytes)||e.bytes<1||!/^[0-9a-f]{64}$/.test(e.sha256))throw Error("invalid catalogue integrity");
    const u=new URL(e.url);
    if(u.protocol!=="https:"||u.username||u.password)throw Error("HTTPS shard required");
    const peak=e.bytes*3+65536; // same raw admission estimate as VEDIC
    if(!Number.isSafeInteger(peak)||reserved+peak>p.maxBytes||desired.length>=p.maxEntries){
      deferred.push(k);continue;
    }
    reserved+=peak;
    desired.push({key:tileIdentity({dataset,revision,crs,pitch:p.pitch,origin:[0,0],
      i:e.i,j:e.j,representation}),url:e.url,bytes:e.bytes,sha256:e.sha256});
  }
  return {desired,missing,deferred,requested:sorted.length,reservedRawEstimate:reserved,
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
export function createPageMemory({policy={},fetcher,subtle}={}){
  const p={...DEFAULT_POLICY,...policy};
  const session=createShardSession({...p,fetcher,subtle});
  let demands=new Map(),admitted=new Map(),signature=null,closed=false;
  const open=()=>{if(closed)throw Error("memory authority closed");};
  function reconcile(next){
    const ordered=[...next.entries()].sort((a,b)=>b[1].priority-a[1].priority ||
      (a[0]<b[0]?-1:a[0]>b[0]?1:0));
    const candidates=new Map();
    for(const [,d] of ordered)for(const entry of d.plan.desired){
      const prior=candidates.get(entry.key);
      if(prior&&(prior.sha256!==entry.sha256||prior.bytes!==entry.bytes))
        throw Error("conflicting immutable partition identity");
      if(!prior)candidates.set(entry.key,entry);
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
    const ready=[],pending=[],rejected=[],deferred=[...demand.plan.deferred];
    for(const e of demand.plan.desired){
      if(!admitted.has(e.key)){deferred.push(e.key);continue;}
      if(failed.has(e.key)){rejected.push(e.key);continue;}
      if(session.borrow(e.key,()=>{}))ready.push(e.key);else pending.push(e.key);
    }
    const missing=[...demand.plan.missing];
    return {ready,pending,failed:rejected,deferred,missing,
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
    borrow(id,key,fn){open();if(!demands.get(id)?.plan.desired.some(e=>e.key===key)||!admitted.has(key))return false;
      return session.borrow(key,fn);},
    retry(){open();session.setDesired([...admitted.values()]);},
    idle:session.idle,
    snapshot(){return {...session.snapshot(),consumers:demands.size,admitted:admitted.size,
      admissionEstimate:[...admitted.values()].reduce((n,e)=>n+e.bytes*3+65536,0)};},
    async close(){closed=true;demands.clear();admitted.clear();return session.close();}
  };
}
