// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const atlas=new URL('../../../atlas/',import.meta.url);
const name='cc001-rn08-national-roads';
const out=new URL('v/'+name+'/',atlas);
const read=async url=>(await readFile(url,'utf8')).replace(/\r\n/g,'\n');
const current=JSON.parse(await read(new URL('current.json',atlas)));
let core=await read(new URL('ventus-corev8engine.js',new URL(current.shell.base,atlas)));
function replace(a,b){assert.equal(core.split(a).length,2,'native seam changed: '+a);core=core.replace(a,b)}
replace('    const GRID_CONFIG = deepFreeze(config);',`    const national = config.find(g=>g.group==='Highway Infrastructure');
    if(!national) throw new Error('Highway Infrastructure missing');
    national.layers.push({id:'national_roads',label:'National Roads (5 × 5 km)',color:'#ffcc66',type:'line',width:2,url:'',preload:false});
    const GRID_CONFIG = deepFreeze(config);
    let rn08Request;
    async function rn08Toggle(visible){
      rn08Request?.abort(); rn08Request=undefined;
      const source=map.getSource('src-national_roads');
      if(!source)return;
      source.setData({type:'FeatureCollection',features:[]});
      if(!visible){updateUIState('national_roads','WAIT');return}
      const request=new AbortController();rn08Request=request;
      const state=RUNTIME_STATE.national_roads;
      updateUIState('national_roads','LOAD');
      const point=map.getCenter();
      try{
        const root=new URL('../../../',location.href);
        const {loadNationalRoads}=await import(new URL('tools/satnav/regional/cc001-national-roads-layer.mjs',root));
        const result=await loadNationalRoads({longitude:point.lng,latitude:point.lat,crs:new URLSearchParams(location.search).get('cc001-crs')||'EPSG:27700',signal:request.signal,onProgress:p=>{if(rn08Request===request)window.__RN08_ROADS__=p}});
        if(rn08Request!==request||request.signal.aborted)return;
        source.setData(result.collection);
        window.__RN08_ROADS__={phase:'ready',...result.metrics};
        updateUIState('national_roads',result.metrics.features?'OK':'EMPTY');
      }catch(error){
        if(rn08Request!==request||request.signal.aborted)return;
        window.__RN08_ROADS__={phase:'failed',error:String(error)};
        updateUIState('national_roads','FAIL');
      }
    }`);
replace("        if (isVisible && layerId !== '400') hydrateLayer(layerId);","        if(layerId==='national_roads'){void rn08Toggle(isVisible);return;}\n        if (isVisible && layerId !== '400') hydrateLayer(layerId);");
replace("            if (p.type === 'supermarket') {",`            if(features[0].layer.id==='l-national_roads'){
                openPopup(e.lngLat, '<b>'+escapeHTML(name)+'</b><br>'+escapeHTML(p.highway)+' · OSM way '+escapeHTML(p.osm_id)+'<br>Access: '+escapeHTML(p.access)+' (unverified)<br><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors · ODbL 1.0</a>');return;
            }
            if (p.type === 'supermarket') {`);
const relative=p=>{assert.ok(p.startsWith('./'));return '../../'+p.slice(2)};
current.shell.index=relative(current.shell.index);current.shell.base=relative(current.shell.base);
for(const c of current.cartridges)c.path=relative(c.path);
const id='rn08-national-roads-core';
current.cartridge_order.push(id);
current.cartridges.push({id,type:'script',slot:'replace-script',replace_script:'ventus-corev8engine.js',path:'./rn08-core.js',bytes:Buffer.byteLength(core),sha256:createHash('sha256').update(core).digest('hex')});
current.composition_id=name;current.composition_version=name;current.live_route='/gridatlas/atlas/v/'+name+'/';delete current.composition_manifest;
await mkdir(out,{recursive:true});
await writeFile(new URL('index.html',out),await read(new URL('index.html',atlas)));
await writeFile(new URL('rn08-core.js',out),core);
await writeFile(new URL('current.json',out),JSON.stringify(current,null,1)+'\n');
console.log(current.live_route);
