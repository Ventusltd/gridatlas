// SPDX-License-Identifier: Apache-2.0
const rad=Math.PI/180;
const freshness=5000;
export function motionBetween(a,b){
  const dy=(b.latitude-a.latitude)*rad;
  const dx=((b.longitude-a.longitude+540)%360-180)*rad*Math.cos((a.latitude+b.latitude)*rad/2);
  return {distance:6371008.8*Math.hypot(dx,dy),heading:(Math.atan2(dx,dy)/rad+360)%360};
}
export function speedText(mps,unit){
  if(!Number.isFinite(mps)||mps<0)return '—';
  const n=mps*(unit==='mph'?3600/1609.344:3.6);
  return n.toFixed(Math.round(n*10)<100?1:0);
}
// Use an anchor across fixes so a walk can eventually clear the error envelope.
// Keep a *separate* observer for the camera, with no GPS uncertainty.
export function createMotion(camera=false){
  let anchor,last,position,speed=null,heading=null,derivedAt=0;
  function reset(){
    anchor=last=position=null;
    speed=heading=null;
    derivedAt=0;
  }
  function read(now=Date.now()){
    if(!last||now-last.timestampMs>freshness||now<last.timestampMs){reset();return null;}
    return {...position,timestampMs:last.timestampMs,speed,heading};
  }
  function update(p,now=Date.now()){
    if(!p||!Number.isFinite(p.timestampMs)||p.timestampMs>now||now-p.timestampMs>freshness||
       !Number.isFinite(p.latitude)||!Number.isFinite(p.longitude)||Math.abs(p.latitude)>90||
       Math.abs(p.longitude)>180||!Number.isFinite(p.accuracyM)||p.accuracyM<0||p.accuracyM>25){
      reset();return null;
    }
    if(last&&p.timestampMs<=last.timestampMs)return read(now);
    if(last&&p.timestampMs-last.timestampMs>freshness)reset();
    const reported=!camera&&Number.isFinite(p.speed)&&p.speed>=0?p.speed:null;
    const dt=anchor?(p.timestampMs-anchor.timestampMs)/1000:0;
    const {distance,heading:bearing}=anchor?motionBetween(anchor,p):{};
    const moved=anchor&&distance>(camera?0.02:Math.max(3,anchor.accuracyM+p.accuracyM));
    if(reported!==null)speed=reported;
    else if(moved){speed=distance/dt;derivedAt=p.timestampMs;}
    else if(camera&&anchor||dt>=5)speed=0;
    else if(!derivedAt||p.timestampMs-derivedAt>3000)speed=null;
    if(!speed)heading=null;
    else if(reported!==null&&Number.isFinite(p.heading)&&p.heading>=0&&p.heading<360)heading=p.heading;
    else if(moved)heading=bearing;
    if(!anchor||moved||camera)anchor=p;
    if(!position||moved||camera||reported>0)position={longitude:p.longitude,latitude:p.latitude};
    last=p;
    return read(now);
  }
  return {update,read,reset};
}
