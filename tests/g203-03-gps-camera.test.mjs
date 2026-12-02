// G203-03: deterministic GPS callback/camera tests against the actual candidate source.
// Run: node tests/g203-03-gps-camera.test.mjs
import { readFileSync } from 'node:fs';
function runGpsRegression(source){
  const cut=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i+1);if(i<0||j<0)throw Error("missing anchor "+a);return source.slice(i,j)};
  const helpers=cut("  let locationRequestedAt = null","  let resumedAt = null");
  const handlers=cut("  function stopTracking(message)","  document.addEventListener('visibilitychange'");
  const code=`
    let clock=10000, zoom=8, max=22, watch=null,generation=0,pendingLocation=false,followCamera=false,fix=null,lastFixMs=-Infinity,permissionDenied=false,picking=null,notice='', roles={from:null}, watchCalls=0, clears=0, nextId=0, renders=0, callbacks=[], jumps=[], pinCalls=0;
    const Date={now:()=>clock}, document={hidden:false}, isSecureContext=true;
    const controls={location:{},stop:{}}, notify=()=>{}, render=()=>renders++;
    const map={getZoom:()=>zoom,getMaxZoom:()=>max,jumpTo:(v)=>{jumps.push(v);if('zoom'in v)zoom=v.zoom;pauseGesture({});}};
    const fieldState=f=>({gpsState:!f?'missing':document.hidden?'background':clock-f.timestampMs>10000?'stale':f.accuracyM>30?'poor':'usable',showMeasuredFix:!!f&&!document.hidden&&clock-f.timestampMs<=10000});
    const setFix=f=>fix=f, setPin=()=>{roles.from='gps';pinCalls++;};
    const navigator={geolocation:{watchPosition:(ok,fail,options)=>{watchCalls++;callbacks.push({ok,fail,options});return ++nextId;},clearWatch:()=>clears++}};
    ${helpers}
    ${handlers}
    return {start:()=>controls.location.onclick(),stop:()=>controls.stop.onclick(),drag:()=>pauseFollow(),pinch:()=>pauseGesture({originalEvent:{}}),programmatic:()=>pauseGesture({}),clock:v=>clock=v,zoom:v=>zoom=v,max:v=>max=v,hidden:v=>document.hidden=v,manualFrom:()=>roles.from='manual',sample:(t,accuracy=5,longitude=-0.1,i=callbacks.length-1)=>callbacks[i].ok({timestamp:t,coords:{longitude,latitude:51.5,accuracy,heading:null,speed:0}}),error:(code,i=callbacks.length-1)=>callbacks[i].fail({code}),state:()=>({watchCalls,clears,jumps,pinCalls,from:roles.from,followCamera,watch,notice,options:callbacks.at(-1)?.options})};
  `;
  const make=()=>new Function(code)();
  let n=0;const checks=[];function check(label,value){if(!value)throw Error(label);checks.push(label);n++;}
  new Function(source);check("complete cartridge parses",true);
  let h=make();h.start();h.start();check("single GPS watch",h.state().watchCalls===1);
  check("no cached fixes requested",h.state().options.maximumAge===0);
  h.sample(9999);check("pre-request fix does not move camera",h.state().jumps.length===0);
  h.clock(10001);h.sample(10001,80);check("poor fix does not move camera",h.state().jumps.length===0);
  h.clock(10002);h.sample(10002);check("first fresh fix zooms to 17",h.state().jumps[0].zoom===17);
  check("empty FROM established once",h.state().pinCalls===1);
  h.zoom(19);h.clock(10003);h.sample(10003,5,-.1003);check("measured movement recentres without changing zoom",h.state().jumps.length===2&&!('zoom'in h.state().jumps[1])&&h.state().jumps[1].center[0]===-.1003);
  h.sample(10003);check("duplicate timestamp ignored",h.state().jumps.length===2);
  h.sample(10002);check("out-of-order timestamp ignored",h.state().jumps.length===2);
  h.pinch();check("pinch pauses follow",!h.state().followCamera);
  h.clock(10004);h.sample(10004);check("paused camera stays put",h.state().jumps.length===2);
  h.start();check("resume follows without another watch or zoom",h.state().watchCalls===1&&h.state().followCamera&&h.state().jumps.length===3&&!('zoom'in h.state().jumps[2]));
  h.programmatic();check("programmatic zoom does not pause follow",h.state().followCamera);
  h.drag();check("drag pauses follow",!h.state().followCamera);
  h.hidden(true);h.clock(10005);h.sample(10005);check("background sample does not move camera",h.state().jumps.length===3);
  h.hidden(false);h.stop();check("stop clears watch",h.state().clears===1&&h.state().watch===null);
  h.start();h.clock(10006);h.sample(10006,5,-.2,0);check("old watch callback rejected",h.state().jumps.length===3);
  h.error(1);check("permission denial stops current watch",h.state().watch===null&&h.state().clears===2&&h.state().notice.includes('denied'));
  h=make();h.manualFrom();h.zoom(19);h.start();h.sample(10000);check("existing closer zoom preserved",h.state().jumps[0].zoom===19);check("manual FROM preserved",h.state().from==='manual'&&h.state().pinCalls===0);
  h=make();h.max(15);h.start();h.sample(10000);check("street zoom respects map maximum",h.state().jumps[0].zoom===15);
  h=make();h.start();h.drag();h.sample(10000);check("drag before first fix prevents camera jump",h.state().jumps.length===0&&h.state().pinCalls===1);
  h=make();h.start();h.error(2);check("temporary loss retains watch",h.state().watchCalls===1&&h.state().watch!==null);h.clock(10001);h.sample(10001);check("fresh signal recovers after loss",h.state().jumps[0].zoom===17);
  check("symmetric gesture registration",['zoomstart','rotatestart','pitchstart'].every(e=>source.includes("map.on('"+e+"',pauseGesture)")&&source.includes("map?.off('"+e+"',pauseGesture)")));
  return {n,checks};
}
const source=readFileSync(new URL('../atlas/modules/g203-03-gps-camera-candidate.js',import.meta.url),'utf8');
const result=runGpsRegression(source);
console.log(JSON.stringify(result,null,2));
