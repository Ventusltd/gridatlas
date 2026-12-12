// Candidate only: project onto eligible directed edges; preserve canonical turn rules.
const segmentKey = e => e.id.slice(0, e.id.lastIndexOf(':'));
const clamp = x => Math.max(0, Math.min(1, x));
const coordinate = (g,id) => {const n=g.sourceVertices.get(id);return [n.lon,n.lat];};
export function snapWalkingSegment(graph, location, maths, project) {
  const p=project(location);
  if(!p?.every(Number.isFinite)) return {reason:'outside-projected-coverage'};
  const candidates=new Map(), seen=new Set();
  for(const e of graph.edges){
    const key=segmentKey(e);
    if(seen.has(key))continue;
    seen.add(key);
    const forward=e.direction===1;
    const a=forward?e.from:e.to,b=forward?e.to:e.from;
    const ca=coordinate(graph,a),cb=coordinate(graph,b);
    const x=project(ca),y=project(cb);
    if(!x?.every(Number.isFinite)||!y?.every(Number.isFinite))continue;
    const dx=y[0]-x[0],dy=y[1]-x[1],den=dx*dx+dy*dy;
    if(!(den>0))continue;
    const f=clamp(((p[0]-x[0])*dx+(p[1]-x[1])*dy)/den);
    const point=f===0?ca:f===1?cb:[ca[0]+f*(cb[0]-ca[0]),ca[1]+f*(cb[1]-ca[1])];
    const distance=maths.distanceKm(...location,...point)*1000;
    if(!Number.isFinite(distance)||distance>10)continue;
    const node=f===0?a:f===1?b:null;
    const identity=node!==null?'node:'+node:'segment:'+key;
    const c={key,a,b,f,node,point,distance};
    if(!candidates.has(identity)||distance<candidates.get(identity).distance)candidates.set(identity,c);
  }
  const ranked=[...candidates.values()].sort((a,b)=>a.distance-b.distance);
  if(!ranked.length)return {reason:'no-eligible-segment-within-10m'};
  if(ranked.length>1&&ranked[1].distance-ranked[0].distance<=3)return {reason:'ambiguous-segment-snap'};
  return ranked[0];
}

// Only split the chosen physical segments, in both permitted directions.
// Virtual vertices cannot connect unrelated ways, even at identical coordinates.
export function attachWalkingEndpoints(graph, from, to) {
  const cuts=new Map(),vertices=new Map(graph.sourceVertices),virtual=new Set();
  function attach(s){
    if(s.node!==null)return s.node;
    let list=cuts.get(s.key);
    if(!list){list=[];cuts.set(s.key,list);}
    const same=list.find(x=>Math.abs(x.f-s.f)<1e-12);
    if(same)return same.id;
    const id='@walk:'+s.key+':'+list.length;
    list.push({...s,id});virtual.add(id);
    vertices.set(id,{id,lon:s.point[0],lat:s.point[1]});
    return id;
  }
  const start=attach(from),end=attach(to);
  if(start===end)return {reason:'identical-snap'};
  if(!cuts.size)return {graph,start,end};
  const edges=[],adj=new Map(),active=new Set(),original=new Map(),byId=new Map();
  function add(e,base){
    edges.push(e);byId.set(e.id,e);original.set(e.id,base);
    active.add(e.from);active.add(e.to);
    if(!adj.has(e.from))adj.set(e.from,[]);
    adj.get(e.from).push(e);
  }
  for(const e of graph.edges){
    const split=cuts.get(segmentKey(e));
    if(!split){add(e,e.id);continue;}
    const ordered=split.map(s=>({id:s.id,f:e.direction===1?s.f:1-s.f})).sort((a,b)=>a.f-b.f);
    const chain=[{id:e.from,f:0},...ordered,{id:e.to,f:1}];
    for(let i=1;i<chain.length;i++){
      const a=chain[i-1],b=chain[i];
      const mm=Math.round(b.f*e.mm)-Math.round(a.f*e.mm);
      if(mm<=0)return {reason:'submillimetre-snap'};
      add({...e,id:e.id+'@'+i,from:a.id,to:b.id,mm},e.id);
    }
  }
  const turnAllowed=(inId,outId)=>{
    const a=byId.get(inId),b=byId.get(outId);
    if(!a||!b||a.to!==b.from)return false;
    if(virtual.has(a.to))return original.get(inId)===original.get(outId);
    return graph.turnAllowed(original.get(inId),original.get(outId));
  };
  return {graph:{...graph,sourceVertices:vertices,edges,adj,active,turnAllowed},start,end};
}
