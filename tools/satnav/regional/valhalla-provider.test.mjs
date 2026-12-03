import assert from 'node:assert/strict';
import {decodeShape,createRegionalProvider} from './valhalla-provider.mjs';
import {createRecovery} from '../line/orient16-recovery-safe.mjs';
const maths={distanceKm:(x,y,a,b)=>Math.hypot((x-a)*69,(y-b)*111),initialBearingDeg:()=>0,distanceToSegmentKm:(x,y,a,b,c,d)=>{const t=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));return {t,foot:[a+t*(c-a),b+t*(d-b)],km:Math.hypot((x-a-t*(c-a))*69,(y-b-t*(d-b))*111)}}};
const from=[-.12,51.5],target=[-.119,51.501],graphRevision='a'.repeat(64);
function encode(points){let last=[0,0],s='';for(const [x,y] of points){const next=[Math.round(y*1e6),Math.round(x*1e6)];for(let i=0;i<2;i++){let d=next[i]-last[i],n=d<0?-2*d-1:2*d;while(n>=32){s+=String.fromCharCode((n%32+32)+63);n=Math.floor(n/32)}s+=String.fromCharCode(n+63)}last=next}return s}
const shape=encode([from,target]);
assert.deepEqual(decodeShape(shape),[from,target]);
for(const bad of ['', '!', '~', encode([[0,91],[1,92]])])assert.throws(()=>decodeShape(bad));
const response=(points=[from,target],hash=graphRevision,status=200)=>new Response(JSON.stringify({trip:{status:0,summary:{length:.15},legs:[{shape:encode(points),maneuvers:[{begin_shape_index:0,instruction:'Continue'}]}]}}),{status,headers:{'X-GridAtlas-Graph-Revision':hash}});
let seen;
const config={endpoint:'/satnav-routing/route',graphRevision,maths,origin:'https://test.invalid'};
const provider=createRegionalProvider({...config,fetcher:async(url,options)=>{seen={url,options};return response()}});
const req={mode:'walking',objective:'shortest',origin:from,target,revision:3,requestId:7,signal:new AbortController().signal};
const good=await provider(req);
assert.equal(good.eligible,true);assert.equal(good.objectiveVerified,false);assert.equal(good.accessVerified,false);assert.equal(good.liveTraffic,false);assert.deepEqual(good.geometry.coordinates,[from,target]);
assert.equal(seen.url,'https://test.invalid/satnav-routing/route');
assert.equal(seen.options.credentials,'omit');assert.equal(seen.options.redirect,'error');assert.equal(seen.options.signal,req.signal);
assert.equal(JSON.parse(seen.options.body).costing,'pedestrian');assert.equal(JSON.parse(seen.options.body).costing_options.pedestrian.disable_hierarchy_pruning,true);
await provider({...req,mode:'driving',objective:'fastest'});assert.equal(JSON.parse(seen.options.body).costing,'auto');
assert.equal(createRegionalProvider({...config,endpoint:'https://third-party.invalid/satnav-routing/route'}),null);
assert.equal(createRegionalProvider({...config,graphRevision:null}),null);
for(const res of [response([from,target],'b'.repeat(64)),response([from,[0,0]]),response([from,from]),response([from,target],graphRevision,403)]){
 const p=createRegionalProvider({...config,fetcher:async()=>res});assert.equal((await p(req)).terminal,true);
}
let now=100000;const recovery=createRecovery({maths,provider,clock:()=>now});
recovery.setJourney({mode:'walking',target});recovery.start();recovery.ingest({longitude:from[0],latitude:from[1],accuracyM:3,timestampMs:now});
for(let i=0;i<20;i++)await new Promise(resolve=>setTimeout(resolve,0));
assert.equal(recovery.tick().status,'tracking');assert.deepEqual(recovery.snapshot().target,target);assert.deepEqual(recovery.snapshot().geometry.coordinates,[from,target]);
recovery.network(false);assert.equal(recovery.snapshot().geometry,null);assert.equal(recovery.snapshot().status,'offline');
recovery.stop();assert.equal(recovery.snapshot().active,false);
console.log('ORIENT-17.2 adapter contracts PASS (synthetic transport only)');
