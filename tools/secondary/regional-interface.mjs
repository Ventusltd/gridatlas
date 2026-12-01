// Source-only candidate; immutable V9.198 inputs remain unchanged.
// Generate replacement native engine plus separate data/card modules.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
function replaceOnce(s, a, b) {
  if (!s.includes(a) || s.indexOf(a) !== s.lastIndexOf(a)) throw Error("Expected one source anchor: " + a.slice(0,100));
  return s.replace(a,b);
}
export function patchNativeEngine(s) {
  s=replaceOnce(s,"    function handleLayerToggle(layerId, isVisible) {",`    // Interface-owned acquisition policy. Native controls remain the sole selection owner.
    const regionalSelected = new Set();
    function regionalEligible(layerId) {
        const threshold = getLayerConfig(layerId)?.acquireMinZoom;
        return threshold === undefined || (regionalSelected.has(layerId) && map.getZoom() >= threshold);
    }
    function handleLayerToggle(layerId, isVisible) {
        if (getLayerConfig(layerId)?.acquireMinZoom !== undefined) {
            if (isVisible) regionalSelected.add(layerId); else regionalSelected.delete(layerId);
        }`);
  s=replaceOnce(s,"if (isVisible && layerId !== '400') hydrateLayer(layerId);","if (isVisible && layerId !== '400' && regionalEligible(layerId)) hydrateLayer(layerId);");
  s=replaceOnce(s,"if (!state || state.loaded || state.loading) return;","if (!state || state.loaded || state.loading || !regionalEligible(layerId)) return;");
  s=replaceOnce(s,"                let features = await fetchAndParseGeoJSON(layerConfig.url);",`                // Selection and zoom can change while waiting for a shared queue slot.
                if (!regionalEligible(layerId)) { state.loading = false; updateUIState(layerId, 'WAIT'); return; }
                let features = await fetchAndParseGeoJSON(layerConfig.url);`);
  s=replaceOnce(s,"    map.on('load', () => {\n        buildDOM();",`    map.on('zoomend', () => {
        for (const layerId of regionalSelected) {
            if (regionalEligible(layerId)) hydrateLayer(layerId);
        }
    });
    map.on('load', () => {
        buildDOM();`);
  // The historical menu inventory deliberately fails closed. Register precisely
  // the one authorised additional layer; preserve all six menus and uniqueness.
  s=replaceOnce(s,"var EXPECTED_ENGINE_LAYERS = 60;","var EXPECTED_ENGINE_LAYERS = 61;");
  s=replaceOnce(s,"var EXPECTED_LAYER_CONTROLS = 63;","var EXPECTED_LAYER_CONTROLS = 64;");
  s=replaceOnce(s,"        && unique.size === EXPECTED_LAYER_CONTROLS","        && unique.has('engine:ukpn_secondary')\n        && unique.size === EXPECTED_LAYER_CONTROLS");
  s=replaceOnce(s,"menu not installed: expected 60 engine + 3 Pipeline News layer controls; found ","menu not installed: expected 61 engine + 3 Pipeline News layer controls; found ");
  return s;
}
export function splitSecondaryAdapter(s) {
  s=replaceOnce(s,"radius:['interpolate',['linear'],['zoom'],14,3,18,8],url:ROUTE,minzoom:14,preload:false","radius:['interpolate',['linear'],['zoom'],7,1,9,1.5,12,2.5,14,4,16,6,18,8],url:ROUTE,minzoom:7,acquireMinZoom:7,preload:false");
  s=replaceOnce(s,"{...l,minzoom:13,preload:false,label:'11 kV (OSM - quarantined)'}","{...l,minzoom:7,acquireMinZoom:7,preload:false,label:'11 kV (OSM)',radius:['interpolate',['linear'],['zoom'],7,1,9,1.5,12,2.5,14,4,16,6,18,8]}");
  const start=s.indexOf("  // Gate native checkbox activation"), end=s.indexOf("  const previousFetch = W.fetch.bind(W);");
  const cardStart=s.indexOf("    function augmentPopup() {"), cardEnd=s.indexOf("    function bindMap() {",cardStart);
  if (!(start>=0 && start<cardStart && cardStart<cardEnd && cardEnd<end)) throw Error("Unexpected predecessor card boundaries");
  let popup=s.slice(cardStart,cardEnd);
  popup=replaceOnce(popup,"map.getZoom()<14 || !main()?.checked","map.getZoom()<7 || !visible()");
  popup=replaceOnce(popup,"map.getZoom()>=16 && main()?.checked","map.getZoom()>=16 && visible()");
  popup=replaceOnce(popup,"detailsFor(feature.id)","data.detailsFor(feature.id)");
  s=s.slice(0,start)+`  const originalInit = W.initVentusMap;
  if (typeof originalInit !== 'function') throw Error('GridAtlas native init unavailable');
  W.initVentusMap = function(options) {return originalInit.call(this,extend(options));};
`+s.slice(end);
  s=replaceOnce(s,"    // Recheck at native queue acquisition, in case zoom or visibility changed while queued.\n    if (zoomGate && !zoomGate.canAcquire()) {zoomGate.defer();throw new DOMException('UKPN acquisition deferred until zoom 14','AbortError');}\n","");
  s=replaceOnce(s,"{normalize,unpack,extend,archive:ARCHIVE,sha256:SHA,source:SOURCE}","{normalize,unpack,extend,detailsFor,archive:ARCHIVE,sha256:SHA,source:SOURCE}");
  const card=`/* Interface-owned selected asset card. No menu mutation. */
(() => {
  'use strict';
  const W=window, doc=W.document, ID='ukpn_secondary';
  const data=W.__GRIDATLAS_MODULES__?.ukpnSecondary;
  if(!data)throw Error('UKPN data adapter must load before card');
  let map=null;
  const visible=()=>map?.getLayer('l-'+ID) && map.getLayoutProperty('l-'+ID,'visibility')==='visible';
${popup}
  let frames=0;
  function attach(){
    map=W.__GRIDATLAS_V9_MAP__ || null;
    if(!map){if(++frames<1200)W.requestAnimationFrame(attach);return;}
    map.on('zoomend',augmentPopup);
    map.on('click',()=>W.setTimeout(augmentPopup,0));
  }
  attach();
})();
`;
  assertDataBoundary(s);
  return {data:s,card};
}
export function assertDataBoundary(source) {
  // Narrow diagnostic: not a sandbox or a substitute for browser tests.
  if (/\b(?:document|querySelector(?:All)?|stopImmediatePropagation|stopPropagation|addEventListener|dispatchEvent)\b|\.\s*(?:checked|disabled|style|innerHTML|appendChild|replaceChildren)\b/.test(source)) throw Error("Data adapter contains protected DOM/control operations");
}
// Derive from the exact assembled engine selected by V9.197 and V9.198,
// not the older immutable shell script. Otherwise the regional replacement
// silently removes the substation intelligence and all carried modules.
export function readPinnedEngine(){
  const atlas=new URL('../../atlas/',import.meta.url);
  const manifest=JSON.parse(fs.readFileSync(new URL('manifests/202612010912-composition.json',atlas),'utf8'));
  const entry=manifest.cartridges.find(c=>c.id==='substation-intelligence');
  if(entry?.path!=='./cartridges/202609062358-substation-intelligence-v9-63.js' || entry.sha256!=='d94b0de50deddac77643325b10fbe490ce44b8c406dbc6c67e6e7cadbdaa8ec6' || entry.replace_script!=='ventus-corev8engine.js') throw Error('Unexpected V9.198 engine pin');
  const bytes=fs.readFileSync(new URL(entry.path,atlas));
  if(createHash('sha256').update(bytes).digest('hex')!==entry.sha256) throw Error('Predecessor engine integrity mismatch');
  return bytes.toString('utf8');
}
export function buildRegional(){
  const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
  const engine=patchNativeEngine(readPinnedEngine());
  const {data,card}=splitSecondaryAdapter(read('./src/202612010912-native-layer.js'));
  for(const source of [engine,data,card])new vm.Script(source);
  return {engine,data,card};
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const dir=process.argv[2];if(!dir)throw Error('usage: node tools/secondary/regional-interface.mjs OUTPUT_DIRECTORY');
  const built=buildRegional();fs.mkdirSync(dir,{recursive:true});
  for(const [name,source] of Object.entries(built))fs.writeFileSync(path.join(dir,name+'.js'),source,{flag:'wx'});
}
