// CC-001 RN13. Node 20+. No dependencies. Synthetic motion, not a navigable route.
// node rn13-london.mjs > trace.json
// node rn13-london.mjs receipt.json
// Dot: use one cold native London map per Linux engine. Capture RN12 browser-tree
// PSS before enabling roads. Prime the initial window to visible and idle, then
// start t=0. Feed fixes at wall-clock offsets without awaiting network responses.
// Use the real loader with the controlled demand below at its planner seam.
// This isolates cache/load behaviour from the eventual choice of radius.
// In the transport intercept the first east-only prefetch, hold for 10 s unless
// aborted. At the turn supersede it. Independently delay the next northern
// cell by 10 s from request. Log actual body bytes including partial transfers.
// Record every decode and commit, including late completions through idle.
// Probe the SAME crossing road on each rendered frame (and heartbeat <=100ms).
// Use the synthetic line below in all traversed cells for deterministic identity, or pin
// an actual shared way and its probe coordinates in a separate real-data run.
// Keep payload provenance explicit. Synthetic payload PSS cannot certify London.
// Sample PSS every 100ms plus coexistence transitions, through final drain.
// Times in receipt are elapsed ms. Bootstrap events use negative offsets.
// Receipt JSON:
// {engine:"chromium"|"webkit", platform:"linux", revision:string,
//  payload:"synthetic"|"federated", baselineKiB:number, idleAt:number,
//  requests:[{cell,start,end,bytes,outcome:"accepted"|"aborted"|"rejected"}],
//  decoded:[{cell,t}], commits:[{cell,t}], frames:[{t,visible:boolean,id:string}],
//  memory:[{t,pssKiB,resident:[cell,...]}]}
// A commit means installing new cell data. resident includes staging and old
// cells. Frames report the expected road under the probe, including blank frames.
// Use monotonic timestamps. Report only cell bodies here, metadata separately.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const A='258/88', B='259/88', E='260/88', N='259/89'
const key=(x,y)=>Math.floor(x/2048)+'/'+Math.floor(y/2048)
const drift=[[0,0],[3,-2],[-4,2],[2,4],[-3,-3],[0,0]]
const fixes=[]
for(let s=0;s<=225;s++){
  const [dx,dy]=s<=30?drift[s%6]:[0,0]
  const x=530029+dx+20*Math.min(75,Math.max(0,s-30))
  const y=180380+dy+20*Math.min(105,Math.max(0,s-105))
  // Approximate WGS84 interpolation of three GDAL anchors. BNG is authoritative.
  const u=(x-530029)/1500,v=(y-180380)/2100
  const lon=-0.127796378084074+u*0.021600969249431+v*0.000782937700297
  const lat=51.5073990902206-u*0.0003468129338+v*0.0188716944795
  const cell=key(x,y)
  const demand=s<51?[A,B]:s<103?[B]:s<106?[B,E]:s<150?[B]:s<200?[B,N]:[N]
  assert(demand.includes(cell))
  fixes.push({t:s*1000,x,y,lon,lat,accuracy:6,speed:s<=30||s>210?0:20,
    heading:s<=30||s>210?null:s<=105?90:0,cell,demand})
}
assert.deepEqual(fixes.filter((f,i)=>i&&f.cell!==fixes[i-1].cell).map(f=>f.t),[51000,200000])
const trace={crs:'EPSG:27700',pitch:2048,fixes,holdMs:{[E]:10000,[N]:10000},
  syntheticWay:{id:'way/9000000000001',xy:[[529990,180380],[531529,180380],[531529,182520]]},
  comparison:{run:48881631928,stationaryPeakDeltaKiB:{chromium:444720,webkit:400872},limitKiB:196608}}
if(!process.argv[2]){
  console.log(JSON.stringify(trace,null,2))
  process.exit(0)
}
const r=JSON.parse(readFileSync(process.argv[2],'utf8'))
const {requests,decoded,commits,frames,memory}=r
const valid=n=>Number.isSafeInteger(n)&&n>=0
assert(['chromium','webkit'].includes(r.engine)&&r.platform==='linux'&&r.revision?.trim())
assert(['synthetic','federated'].includes(r.payload)&&valid(r.baselineKiB)&&r.baselineKiB>0)
assert(Number.isFinite(r.idleAt)&&r.idleAt>=225000)
const errors=[]
function check(ok,msg){if(!ok)errors.push(msg)}
const by=(list,c)=>list.filter(e=>e.cell===c)
const cells=[A,B,E,N]
for(const a of [...requests,...decoded,...commits])assert(cells.includes(a.cell))
for(const q of requests)assert(valid(q.bytes)&&Number.isFinite(q.start)&&q.start<=q.end&&Number.isFinite(q.end)&&q.end<=r.idleAt)
for(const e of [...decoded,...commits])assert(Number.isFinite(e.t)&&e.t<=r.idleAt)
check(!requests.some(q=>q.start>=0&&q.start<31000),'stationary fetch')
for(const c of cells){
  const qs=by(requests,c),q=qs[0],ds=by(decoded,c),cs=by(commits,c)
  check(qs.length===1,'missing or repeated request '+c)
  if(!q)continue
  if(c===E){
    check(q.start>=103000&&q.start<106000&&q.end>=106000,'east request must span turn')
    check(q.outcome==='aborted'||(q.outcome==='rejected'&&q.end-q.start>=10000),'stale outcome')
    check(!cs.length,'stale commit')
    continue
  }
  check(q.bytes>0&&q.outcome==='accepted'&&ds.length===1&&cs.length===1&&
    q.end<=ds[0]?.t&&ds[0]?.t<=cs[0]?.t,'fetch/decode/install '+c)
  if(c===N)check(q.start>=150000&&q.start<151000&&q.end-q.start>=10000&&cs[0]?.t<=200000,'north delay or readiness')
  else check(cs[0]?.t<0,'initial load '+c)
}
for(const list of [frames,memory]){
  assert(list.length&&list.every((p,i)=>Number.isFinite(p.t)&&(!i||p.t>=list[i-1].t)))
  check(list[0].t<=0&&list.at(-1).t>=r.idleAt&&list.every((p,i)=>!i||p.t-list[i-1].t<=250),'incomplete frame or PSS sampling')
}
const live=frames.filter(f=>f.t>=0)
assert(live.length&&live.every(f=>typeof f.visible==='boolean'))
const id=live[0].id
check(/^way\/\d+$/.test(id)&&live.every(f=>f.id===id)&&
  (r.payload!=='synthetic'||id===trace.syntheticWay.id),'road identity')
let gapMs=0
for(let i=0;i<live.length;i++)if(!live[i].visible)gapMs+=(live[i+1]?.t??live[i].t)-live[i].t
check(live.every(f=>f.visible),'visible gap')
assert(memory.every(p=>valid(p.pssKiB)&&p.pssKiB>0&&Array.isArray(p.resident)))
const overlap=memory.filter(p=>p.t>=(by(decoded,N)[0]?.t??Infinity)&&p.resident.includes(B)&&p.resident.includes(N))
check(overlap.length>0,'missing B/N coexistence sample')
const peak=list=>list.length?list.reduce((n,p)=>Math.max(n,p.pssKiB),0)-r.baselineKiB:null
check(peak(memory)<=trace.comparison.limitKiB,'192 MiB exceeded')
console.log(JSON.stringify({engine:r.engine,revision:r.revision,payload:r.payload,
  fetchedBytes:requests.reduce((n,q)=>n+q.bytes,0),decodedCells:decoded.map(d=>d.cell),
  id,gapMs,overlapPeakDeltaKiB:peak(overlap),peakDeltaKiB:peak(memory),
  stationaryPeakDeltaKiB:trace.comparison.stationaryPeakDeltaKiB[r.engine],errors},null,2))
if(errors.length)process.exitCode=1
