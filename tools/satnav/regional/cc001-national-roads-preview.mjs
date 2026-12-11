// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const atlas=new URL('../../../atlas/',import.meta.url);
const name='cc001-rn08-national-roads';
const out=new URL('v/'+name+'/',atlas);
const read=async url=>(await readFile(url,'utf8')).replace(/\r\n/g,'\n');
const current=JSON.parse(await read(new URL('current.json',atlas)));
const target='ventus-corev8engine.js';
const slots=current.cartridges.filter(c=>c.slot==='replace-script'&&c.replace_script===target);
assert.equal(slots.length,1,'expected one active native engine cartridge');
const [native]=slots;
const source=await read(new URL(native.path,atlas));
assert.equal(createHash('sha256').update(source).digest('hex'),native.sha256,'pinned native engine source drifted');
let core=source;
function replace(a,b){assert.equal(core.split(a).length,2,'native seam changed: '+a);core=core.replace(a,b)}
replace('    const GRID_CONFIG = deepFreeze(config);',`    const national = config.find(g=>g.group==='Highway Infrastructure');
    if(!national) throw new Error('Highway Infrastructure missing');
    national.layers.push({id:'national_roads',label:'National Roads (5 × 5 km)',color:'#ffcc66',type:'line',width:2,url:'',preload:false});
    const GRID_CONFIG = deepFreeze(config);
    let rn08Request, rn08LayerUrl;
    function rn09ReadWindow(input,request){
      const worker=new Worker(new URL('tools/satnav/regional/cc001-national-roads.worker.mjs',new URL('../../../',location.href)),{type:'module'});
      return new Promise((resolve,reject)=>{
        const signal=request.signal;
        const finish=(callback,value)=>{
          signal.removeEventListener('abort',cancel);
          worker.terminate();
          // Timestamp the return of terminate(), not proof of OS memory release.
          if(callback===resolve)value.workerTerminationRequestedAt=performance.now();
          callback(value);
        };
        const cancel=()=>finish(reject,signal.reason);
        signal.addEventListener('abort',cancel,{once:true});
        worker.onerror=e=>finish(reject,new Error(e.message||'National Roads worker failed'));
        worker.onmessage=({data})=>{
          if(data.progress){if(rn08Request===request)window.__RN08_ROADS__=data.progress;return}
          if(data.error)finish(reject,new Error(data.error));
          else finish(resolve,data);
        };
        worker.postMessage(input);
      });
    }
    async function rn08Toggle(visible){
      rn08Request?.abort(); rn08Request=undefined;
      const source=map.getSource('src-national_roads');
      if(!source)return;
      source.setData({type:'FeatureCollection',features:[]});
      if(rn08LayerUrl){URL.revokeObjectURL(rn08LayerUrl);rn08LayerUrl=null}
      if(!visible){updateUIState('national_roads','WAIT');return}
      const request=new AbortController();rn08Request=request;
      updateUIState('national_roads','LOAD');
      window.__RN08_ROADS__={phase:'loading'};
      const point=map.getCenter();
      try{
        const started=performance.now();
        const result=await rn09ReadWindow({longitude:point.lng,latitude:point.lat,crs:new URLSearchParams(location.search).get('cc001-crs')||'EPSG:27700'},request);
        if(rn08Request!==request||request.signal.aborted)return;
        // RN11: only the browser harness installs this barrier. Keep the same
        // Blob live, and do not create its URL or submit it until released.
        let rn11PreSubmit;
        if(typeof window.__RN11_BEFORE_SET_DATA__==='function'){
          const barrierEnteredAt=performance.now();
          await window.__RN11_BEFORE_SET_DATA__({
            workerTerminationRequestedAt:result.workerTerminationRequestedAt,
            barrierEnteredAt,blobBytes:result.blob.size
          });
          const barrierResumedAt=performance.now();
          rn11PreSubmit={workerTerminationRequestedAt:result.workerTerminationRequestedAt,
            barrierEnteredAt,barrierResumedAt,barrierHeldMs:barrierResumedAt-barrierEnteredAt};
          if(rn08Request!==request||request.signal.aborted)return;
        }
        rn08LayerUrl=URL.createObjectURL(result.blob);
        source.setData(rn08LayerUrl);
        const submittedAt=performance.now();
        window.__RN08_ROADS__={phase:'ready',...result.metrics,submittedAt,loadAndSubmitMs:submittedAt-started,...(rn11PreSubmit?{rn11PreSubmit}:{})};
        updateUIState('national_roads',result.metrics.missing||result.metrics.affected||result.metrics.unresolved?'PARTIAL':result.metrics.features?'OK':'EMPTY');
      }catch(error){
        if(rn08Request!==request||request.signal.aborted)return;
        window.__RN08_ROADS__={phase:'failed',error:String(error)};
        updateUIState('national_roads','FAIL');
      }
    }`);
replace("        if (layerId === 'ukpn_secondary') requestUKPNViewport();\n        else if (isVisible",
        "        if (layerId === 'national_roads') { void rn08Toggle(isVisible); return; }\n        if (layerId === 'ukpn_secondary') requestUKPNViewport();\n        else if (isVisible");
replace('var EXPECTED_ENGINE_LAYERS = 61;', 'var EXPECTED_ENGINE_LAYERS = 62;');
replace('var EXPECTED_LAYER_CONTROLS = 64;', 'var EXPECTED_LAYER_CONTROLS = 65;');
replace("unique.has('engine:ukpn_secondary')", "unique.has('engine:ukpn_secondary') && unique.has('engine:national_roads')");
replace('expected 61 engine + 3 Pipeline News layer controls;', 'expected 62 engine + 3 Pipeline News layer controls;');
replace("            if (p.type === 'supermarket') {",`            if(features[0].layer.id==='l-national_roads'){
                openPopup(e.lngLat, '<b>'+escapeHTML(name)+'</b><br>'+escapeHTML(p.highway)+' · OSM way '+escapeHTML(p.osm_id)+'<br>Access: '+escapeHTML(p.access)+' (unverified)<br><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors · ODbL 1.0</a>');return;
            }
            if (p.type === 'supermarket') {`);
const relative=p=>{assert.ok(p.startsWith('./'));return '../../'+p.slice(2)};
current.shell.index=relative(current.shell.index);current.shell.base=relative(current.shell.base);
for(const c of current.cartridges)c.path=relative(c.path);
// Preserve the existing slot, ID, order and all after-cartridge anchors.
Object.assign(native,{path:'./rn08-core.js',bytes:Buffer.byteLength(core),sha256:createHash('sha256').update(core).digest('hex')});
assert.equal(current.cartridge_order.filter(id=>id===native.id).length,1);
current.composition_id=name;current.composition_version=name;current.live_route='/gridatlas/atlas/v/'+name+'/';delete current.composition_manifest;
await mkdir(out,{recursive:true});
await writeFile(new URL('index.html',out),await read(new URL('index.html',atlas)));
await writeFile(new URL('rn08-core.js',out),core);
await writeFile(new URL('current.json',out),JSON.stringify(current,null,1)+'\n');
console.log(current.live_route);
