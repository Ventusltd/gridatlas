import {routeCandidate} from './snapshot-routing-r04.mjs';
function runTests(routeCandidate){
 let assertions=0,comparisons=0;
 const check=(condition,label)=>{assertions++;if(!condition)throw Error(label)};
 const graph=(n,edges,turnAllowed=()=>true)=>{const active=new Set(Array.from({length:n},(_,i)=>String(i))),adj=new Map();for(const e of edges){if(!adj.has(e.from))adj.set(e.from,[]);adj.get(e.from).push(e)}return {mode:"driving",issues:[],active,adj,edges,turnAllowed}};
 const edge=(id,from,to,mm=1,ms=1)=>({id:String(id),from:String(from),to:String(to),mm,ms});
 const g=graph(5,[edge(0,0,1,2,9),edge(1,0,2,3,1),edge(2,1,3,2,9),edge(3,2,3,3,1),edge(4,3,4,1,1)]);
 check(routeCandidate(g,"0","4").distanceMm===5,"shortest objective");
 check(routeCandidate(g,"0","4","estimated-fastest").estimatedMs===3,"time objective");
 check(routeCandidate(g,"0","4","shortest",{maxStates:1}).reason==="state-budget","expanded budget");
 check(routeCandidate(g,"0","4","shortest",{maxQueued:1}).reason==="queue-budget","queue budget");
 check(routeCandidate(g,"0","4","shortest",{maxDiscovered:1}).reason==="discovery-budget","discovery budget");
 check(routeCandidate(g,"0","4","shortest",{maxTransitions:1}).reason==="transition-budget","transition budget");
 check(routeCandidate(g,"0","4","shortest",{maxQueued:0}).reason==="invalid-budget","invalid budget");
 check(routeCandidate(graph(2,[edge(0,0,1,-1)]),"0","1").reason==="invalid-edge-cost","negative edge");
 check(routeCandidate(graph(3,[edge(0,0,1,Number.MAX_SAFE_INTEGER),edge(1,1,2,1)]),"0","2").reason==="cost-overflow","overflow");
 check(routeCandidate(graph(2,[edge(0,0,1,1,null)]),"0","1","estimated-fastest").reason==="unresolved-speed-model","unknown speed");
 check(routeCandidate(graph(3,[edge(0,0,1),edge(1,1,2)],()=>false),"0","2").reason==="no-connection-in-snapshot","turn restriction");
 check(routeCandidate(g,"0","0").edges.length===0,"identical endpoints");
 const fan=graph(1002,Array.from({length:1000},(_,i)=>edge(i,0,i+1)));
 check(routeCandidate(fan,"0","1001","shortest",{maxQueued:16}).reason==="queue-budget","large fan-out refusal");
 let seed=123456789;
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed};
 for(let k=0;k<60;k++){
   const n=7,es=[];for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j&&rand()%3===0)es.push(edge(es.length,i,j,1+rand()%80,1+rand()%90));
   const gg=graph(n,es,(a,b)=>(Number(a)*13+Number(b)*7+k)%5!==0);
   for(const objective of ["shortest","estimated-fastest"]){
     const w=e=>objective==="shortest"?e.mm:e.ms;
     for(const start of gg.active){
       const d=es.map(e=>e.from===start?w(e):Infinity);
       for(let pass=0;pass<es.length;pass++){let changed=false;for(let i=0;i<es.length;i++)if(Number.isFinite(d[i]))for(let j=0;j<es.length;j++)if(es[i].to===es[j].from&&gg.turnAllowed(es[i].id,es[j].id)&&d[i]+w(es[j])<d[j]){d[j]=d[i]+w(es[j]);changed=true}if(!changed)break}
       for(const end of gg.active){
         const expected=start===end?0:Math.min(Infinity,...d.filter((_,i)=>es[i].to===end));
         const got=routeCandidate(gg,start,end,objective);comparisons++;
         check((got.status==="candidate"?(objective==="shortest"?got.distanceMm:got.estimatedMs):Infinity)===expected,"Bellman-Ford cost parity");
         if(got.status==="candidate"){
           let at=start,last=null,sum=0;for(const id of got.edges){const e=es[Number(id)];check(e.from===at,"edge chain");if(last!==null)check(gg.turnAllowed(last,id),"turn allowed");at=e.to;last=id;sum+=w(e);}
           check(at===end&&sum===expected,"route endpoint and cost");
           check(got.peakQueued<=400000&&got.discovered<=400000&&got.transitions<=3200000,"reported budget");
         }
       }
     }
   }
 }
 return {assertions,comparisons};
}
console.log(JSON.stringify(runTests(routeCandidate)));
