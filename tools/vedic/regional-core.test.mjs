import {tileCover,regionalWindow,tileIdentity,createRegionalPool} from "./regional-core.mjs";
function runTests(){
 let assertions=0,zeroComparisons=0,bufferComparisons=0;const check=(v,m)=>{assertions++;if(!v)throw Error(m)};
 const ids=a=>a.map(t=>t.i+"/"+t.j).join(",");
 const key=(i,j)=>i+"/"+j;
 // Independent parametric clipping + floating Euclidean distance via point-to-edge projections.
 function oracle(a,b,x,y,p,r,metric){
 const l=x*p,d=y*p,h=l+p,u=d+p;
 function clip(L,D,H,U){let lo=0,hi=1;for(const [v,w,m,M] of [[a[0],b[0],L,H],[a[1],b[1],D,U]]){if(v===w){if(v<m||v>M)return false;continue}let t=(m-v)/(w-v),s=(M-v)/(w-v);lo=Math.max(lo,Math.min(t,s));hi=Math.min(hi,Math.max(t,s));}return lo<=hi+1e-14}
 if(metric==="square")return clip(l-r,d-r,h+r,u+r);
 if(clip(l,d,h,u))return true;if(!r)return false;
 const dist=(q,c,e)=>{let dx=e[0]-c[0],dy=e[1]-c[1],den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((q[0]-c[0])*dx+(q[1]-c[1])*dy)/den)):0;return Math.hypot(q[0]-c[0]-t*dx,q[1]-c[1]-t*dy)};
 const corners=[[l,d],[h,d],[h,u],[l,u]];
 return Math.min(...corners.flatMap((c,i)=>[dist(c,a,b),dist(a,c,corners[(i+1)%4]),dist(b,c,corners[(i+1)%4])]))<=r+1e-9;
 }
 let state=12345;const draw=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(state/4294967296*20001)-10000};
 const cases=[[[1948,2058],[2058,1948]],[[0,0],[4096,4096]],[[0,0],[0,4096]],[[0,0],[0,0]],[[-2048,-2048],[2048,2048]]];
 for(let k=0;k<10000;k++)cases.push([[draw(),draw()],[draw(),draw()]]);
 for(const [a,b] of cases){
 const actual=new Set(tileCover([a,b]).map(t=>key(t.i,t.j)));let expected=0;
 for(let j=Math.floor(Math.min(a[1],b[1])/2048)-1;j<=Math.floor(Math.max(a[1],b[1])/2048);j++)for(let i=Math.floor(Math.min(a[0],b[0])/2048)-1;i<=Math.floor(Math.max(a[0],b[0])/2048);i++){const hit=oracle(a,b,i,j,2048,0,"euclidean");zeroComparisons++;check(actual.has(key(i,j))===hit,"zero oracle");expected+=Number(hit)}
 check(actual.size===expected,"no extra tiles");
 }
 for(let k=0;k<1000;k++){
 const a=[draw(),draw()],b=[draw(),draw()],r=k%5===0?0:1+Math.abs(draw()%1200);
 for(const metric of ["square","euclidean"]){
 const actual=new Set(tileCover([a,b],{radius:r,metric}).map(t=>key(t.i,t.j)));let expected=0;
 for(let j=Math.floor((Math.min(a[1],b[1])-r)/2048)-1;j<=Math.floor((Math.max(a[1],b[1])+r)/2048);j++)for(let i=Math.floor((Math.min(a[0],b[0])-r)/2048)-1;i<=Math.floor((Math.max(a[0],b[0])+r)/2048);i++){const hit=oracle(a,b,i,j,2048,r,metric);bufferComparisons++;check(actual.has(key(i,j))===hit,"buffer oracle");expected+=Number(hit)}
 check(actual.size===expected,"no extra buffer tiles");check(ids(tileCover([a,b],{radius:r,metric}))===ids(tileCover([b,a],{radius:r,metric})),"reversal");
 }}
 check(ids(tileCover([[1948,2058],[2058,1948]]))==="0/0,1/0,0/1","inherited defect");
 check(tileCover([[0,0]]).length===4,"corner");check(tileCover([[1,1]],{pitch:1,radius:1,metric:"euclidean"}).length===12,"tangent");
 check(tileCover([[0,0],[50000,0]]).length>regionalWindow([0,0]).length,"long path");
 check(regionalWindow([0,0]).length===36,"aligned window");check(regionalWindow([1024,1024]).length===25,"offset window");
 check(regionalWindow([0,0],{halo:500}).length<=49,"halo");
 check(ids(tileCover([[0,0],[1,1],[1,1]]))===ids(tileCover([[0,0],[1,1]])),"repeat");
 check(tileIdentity({dataset:"road",revision:"v1",crs:"EPSG:27700",pitch:2048,i:-1,j:2,representation:"graph"})!==tileIdentity({dataset:"road",revision:"v2",crs:"EPSG:27700",pitch:2048,i:-1,j:2,representation:"graph"}),"revision key");
 for(const action of [()=>tileCover([[NaN,1]]),()=>tileCover([[1,1]],{radius:-1}),()=>tileCover([[1.0001,1]]),()=>tileCover([[0,0],[1e6,1e6]],{maxCandidates:10})]){let threw=false;try{action()}catch{threw=true}check(threw,"invalid/budget")}
 const pool=createRegionalPool({maxBytes:100,maxConcurrent:2,maxEntries:3});
 pool.setDesired([{key:"a",peakBytes:60},{key:"b",peakBytes:40}]);let s=pool.admit().started;check(s.length===2,"concurrency");check(pool.snapshot().reservedBytes===100,"reserve");
 const c=pool.setDesired([{key:"c",peakBytes:60}]);check(c.cancel.length===2,"cancel");check(pool.admit().started.length===0,"no early release");check(!pool.settle(s[0].token,{ok:true,bytes:30}).accepted,"late discard");
 let n=pool.admit().started;check(n.length===1,"admit after settle");check(!pool.settle(s[1].token,{ok:true,bytes:20}).accepted,"second stale");check(pool.settle(n[0].token,{ok:true,bytes:60}).accepted,"commit");
 pool.setDesired([{key:"d",peakBytes:80}]);let d=pool.admit();check(d.evicted[0]==="c"&&d.started.length===1,"eviction");check(pool.snapshot().residentBytes+pool.snapshot().reservedBytes<=100,"bounded");
 check(!pool.settle(d.started[0].token,{ok:true,bytes:81}).accepted,"overflow reject");check(pool.snapshot().reservedBytes===0,"release");
 for(let k=0;k<1000;k++){pool.setDesired([{key:"cycle-"+k,peakBytes:80}]);let a=pool.admit();check(a.started.length===1,"cycle admit");check(pool.settle(a.started[0].token,{ok:true,bytes:60}).accepted,"cycle settle");const v=pool.snapshot();check(v.residentBytes+v.reservedBytes<=100&&v.inflight===0,"cycle bound")}
 return {assertions,zeroComparisons,bufferComparisons,segments:cases.length,bufferedSegments:2000,cycles:1000};
}
console.log(JSON.stringify(runTests()));
