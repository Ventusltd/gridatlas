// SPDX-License-Identifier: Apache-2.0
// KUIPER-R04 isolated candidate. Existing V9.217 runtime pins are unchanged.
// Reuse the inherited topology compiler and graph construction; replace only the route search.
export {buildRoutingGraph,weakComponents} from './snapshot-routing.mjs';
export function routeCandidate(g,start,end,objective="shortest",options={}){
  const fail=reason=>({status:"unavailable",reason});
  const {maxStates=100000,maxQueued=Math.min(1000000,maxStates*4),maxDiscovered=Math.min(1000000,maxStates*4),maxTransitions=Math.min(5000000,maxStates*32)}=options;
  if(!["shortest","estimated-fastest"].includes(objective)||objective==="estimated-fastest"&&g.mode!=="driving")return fail("objective");
  if(g.issues.length)return fail("unresolved-topology");
  if(!g.active.has(start)||!g.active.has(end))return fail("endpoint-not-in-eligible-graph");
  if(![maxStates,maxQueued,maxDiscovered,maxTransitions].every(n=>Number.isSafeInteger(n)&&n>0))return fail("invalid-budget");
  if(objective==="estimated-fastest"&&g.edges.some(e=>e.ms===null))return fail("unresolved-speed-model");
  // Stable priority: for equal cost, last inserted wins, matching the inherited sort/pop.
  const heap=[],less=(a,b)=>a.cost<b.cost||a.cost===b.cost&&a.serial>b.serial;
  function push(q){
    let i=heap.length;heap.push(q);
    while(i>0){const p=(i-1)>>1;if(!less(heap[i],heap[p]))break;[heap[i],heap[p]]=[heap[p],heap[i]];i=p;}
  }
  function pop(){
    const first=heap[0],last=heap.pop();
    if(heap.length){heap[0]=last;let i=0;
      for(;;){const l=i*2+1,r=l+1;let j=i;if(l<heap.length&&less(heap[l],heap[j]))j=l;if(r<heap.length&&less(heap[r],heap[j]))j=r;if(j===i)break;[heap[i],heap[j]]=[heap[j],heap[i]];i=j;}
    }return first;
  }
  let serial=0,expanded=0,transitions=0,peakQueued=1;
  const first={node:start,last:null,cost:0,mm:0,ms:0,prev:null,serial:serial++};
  const key=q=>JSON.stringify([q.node,q.last]),best=new Map([[key(first),0]]);
  push(first);
  while(heap.length){
    const q=pop();if(q.cost!==best.get(key(q)))continue;
    if(++expanded>maxStates)return fail("state-budget");
    if(q.node===end){
      const edges=[];for(let p=q;p.prev;p=p.prev)edges.push(p.last);
      return {status:"candidate",objective,distanceMm:q.mm,estimatedMs:objective==="estimated-fastest"?q.ms:null,edges:edges.reverse(),expanded,transitions,peakQueued,discovered:best.size,scope:"mapped snapshot only; not legal or live route certification"};
    }
    for(const e of g.adj.get(q.node)??[]){
      if(++transitions>maxTransitions)return fail("transition-budget");
      if(q.last!==null&&!g.turnAllowed(q.last,e.id))continue;
      if(!Number.isSafeInteger(e.mm)||e.mm<=0||e.ms!==null&&(!Number.isSafeInteger(e.ms)||e.ms<=0))return fail("invalid-edge-cost");
      const mm=q.mm+e.mm,ms=q.ms+(e.ms??0),cost=objective==="shortest"?mm:ms;
      if(![mm,ms,cost].every(Number.isSafeInteger))return fail("cost-overflow");
      const r={node:e.to,last:e.id,cost,mm,ms,prev:q,serial:serial++},k=key(r);
      if(cost>=(best.get(k)??Infinity))continue;
      if(!best.has(k)&&best.size>=maxDiscovered)return fail("discovery-budget");
      if(heap.length>=maxQueued)return fail("queue-budget");
      best.set(k,cost);push(r);peakQueued=Math.max(peakQueued,heap.length);
    }
  }
  return fail("no-connection-in-snapshot");
}
