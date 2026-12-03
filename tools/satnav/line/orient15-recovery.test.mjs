// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createRecovery} from './orient15-recovery.mjs';
let checks=0;const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
const xy=(x,y)=>[x/100000,y/100000];
const maths={distanceKm:(a,b,c,d)=>Math.hypot(c-a,d-b)*100,
 initialBearingDeg:(a,b,c,d)=>(Math.atan2(c-a,d-b)*180/Math.PI+360)%360,
 distanceToSegmentKm:(x,y,a,b,c,d)=>{const t=Math.max(0,Math.min(1,((x-a)*(c-a)+(y-b)*(d-b))/((c-a)**2+(d-b)**2)));const foot=[a+t*(c-a),b+t*(d-b)];return {t,foot,km:Math.hypot(x-foot[0],y-foot[1])*100};}};
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function harness(opts={}){
 let t=100000;const calls=[];
 const provider=req=>new Promise(resolve=>calls.push({req,resolve}));
 const c=createRecovery({maths,provider,clock:()=>t,timeoutMs:4000,cooldownMs:0,...opts});
 const sample=(x,y,a=4,advance=1000)=>{t+=advance;return c.ingest({longitude:xy(x,y)[0],latitude:xy(x,y)[1],accuracyM:a,timestampMs:t});};
 const journey=(mode='walking',target=xy(200,0),objective='shortest')=>{c.setJourney({mode,target,objective});c.start();};
 const resolve=(i,coords=[xy(0,0),xy(200,0)],over={})=>{const {req}=calls[i];calls[i].resolve({eligible:true,graphRevision:'synthetic-A',requestId:req.requestId,revision:req.revision,mode:req.mode,objective:req.objective,geometry:{type:'LineString',coordinates:coords},...over});};
 return {c,calls,sample,journey,resolve,advance:n=>{t+=n;return c.tick();}};
}
for(const mode of ['walking','driving']){
 const h=harness();h.journey(mode);h.sample(0,0);await settle();eq(h.calls.length,1);h.resolve(0);await settle();eq(h.c.snapshot().status,'tracking');
 const offset=mode==='walking'?30:45;
 eq(h.sample(5,offset).status,'suspect');eq(h.c.snapshot().geometry,null);eq(h.sample(6,offset).status,'suspect');
 // Same fix/tick must not count as an independent observation.
 for(let i=0;i<10;i++)eq(h.c.tick().status,'suspect');
 eq(h.sample(7,offset).status,'routing');await settle();eq(h.calls.length,2);eq(h.calls[1].req.origin,xy(7,offset));eq(h.c.snapshot().target,xy(200,0));
 h.resolve(1,[xy(7,offset),xy(200,0)]);await settle();eq(h.c.snapshot().status,'tracking');
 eq(h.c.network(false).geometry,null);eq(h.c.snapshot().status,'offline');eq(h.c.network(true).status,'routing');await settle();eq(h.calls.length,3);
 h.c.stop();eq(h.calls[2].req.signal.aborted,true);h.resolve(2);await settle();eq(h.c.snapshot().status,'stopped');eq(h.c.snapshot().instruction,null);
}
{
 const h=harness();h.journey('driving');h.sample(0,0);await settle();h.resolve(0);await settle();
 eq(h.sample(3,30).status,'tracking'); // same displacement is suspect for walking
 eq(h.sample(4,0,50).status,'waiting-gps');eq(h.c.snapshot().geometry,null);
 h.sample(5,0);await settle();eq(h.calls.length,2);h.resolve(1);await settle();
 eq(h.advance(5001).status,'waiting-gps');eq(h.c.snapshot().instruction,null);
}
{
 const h=harness();h.journey();h.sample(0,0);await settle();eq(h.advance(4000).status,'timeout');eq(h.calls[0].req.signal.aborted,true);h.resolve(0);await settle();eq(h.c.snapshot().geometry,null);
}
{
 const h=harness();h.journey();h.sample(0,0);await settle();h.resolve(0,[xy(0,0),xy(100,100),xy(0,100),xy(100,0)]);await settle();
 eq(h.sample(50,50).status,'uncertain');eq(h.c.snapshot().instruction,null);eq(h.c.snapshot().geometry,null);
}
{
 const h=harness();h.journey();h.sample(0,0);await settle();h.resolve(0);await settle();
 eq(h.sample(150,0).status,'uncertain');eq(h.c.snapshot().geometry,null);
}
{
 const h=harness({provider:null});h.journey('walking');eq(h.sample(0,0).status,'unavailable');eq(h.c.snapshot().instruction,null);
 h.journey('direct');eq(h.sample(10,0).status,'manual');eq(h.c.snapshot().instruction.kind,'direct');eq(h.c.network(false).instruction.kind,'direct');
 eq(h.c.pause().follow,false);h.journey('direct',xy(300,0));eq(h.c.snapshot().follow,false);eq(h.c.resume().follow,true);eq(h.c.snapshot().target,xy(300,0));
 eq(h.advance(10001).instruction,null);
}
for(let i=0;i<1000;i++){
 const h=harness();h.journey('walking');h.sample(0,0);await settle();
 h.c.pause();h.journey(i%2?'direct':'driving',xy(400+i,0),i%2?'shortest':'fastest');
 eq(h.calls[0].req.signal.aborted,true);h.sample(1,0);await settle();h.resolve(0);await settle();
 const s=h.c.snapshot();eq(s.target,xy(400+i,0));eq(s.follow,false);eq(s.geometry,null);
 eq(s.instruction?.kind??null,i%2?'direct':null);eq(s.status,i%2?'manual':'routing');
 if(i%2===0){h.resolve(1,undefined,{requestId:-1});await settle();eq(h.c.snapshot().status,'unavailable');}
 h.c.stop();eq(h.c.snapshot().instruction,null);
}
console.log(JSON.stringify({suite:'ORIENT-15',assertions:checks,raceScenarios:1000,status:'PASS',geometry:'synthetic planar maths; real route-follower imported'}));
