import assert from 'node:assert/strict';
import {chromium,webkit} from 'playwright';
const engine=process.env.RN08_BROWSER;
assert.ok(['chromium','webkit'].includes(engine));
const browser=await ({chromium,webkit})[engine].launch();
const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
try{
 await page.goto('http://127.0.0.1:8873/atlas/v/cc001-rn08-national-roads/',{waitUntil:'domcontentloaded',timeout:90000});
 await page.waitForFunction(()=>document.querySelector('#satnav-compact')?.satnavSurvey?.getMap()?.getLayer('l-national_roads'),null,{timeout:120000});
 const oldIds=['motorways','trunk_roads','primary_roads'];
 const getMap=()=>document.querySelector('#satnav-compact').satnavSurvey.getMap();
 const toggle=async visible=>page.evaluate(v=>{
  const input=document.querySelector('#scada-ui-container input[data-layer-id="national_roads"]');
  if(input.checked!==v)input.click();
 },visible);
 const baseline=await page.evaluate(ids=>{const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();return ids.map(id=>[id,!!map.getLayer('l-'+id),map.getLayoutProperty('l-'+id,'visibility'),document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]').checked])},oldIds);
 assert.ok(baseline.every(x=>x[1]));
 for(const [name,position] of [['Lincolnshire',[-0.3,53.12]],['London',[-0.1278,51.5074]]]){
  await page.evaluate(p=>{const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();map.jumpTo({center:p,zoom:13});window.__RN08_ROADS__=null;},position);
  await toggle(true);
  await page.waitForFunction(()=>['ready','failed'].includes(window.__RN08_ROADS__?.phase),null,{timeout:180000});
  const m=await page.evaluate(()=>window.__RN08_ROADS__);
  console.log(JSON.stringify({engine,name,...m}));assert.equal(m.phase,'ready',JSON.stringify(m));assert.ok(m.features>0);assert.equal(m.unresolved,0);
  await page.waitForFunction(()=>{const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();return map.queryRenderedFeatures({layers:['l-national_roads']}).length>0},null,{timeout:60000});
  const selected=await page.evaluate(()=>{
   const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();
   const canvas=map.getCanvas(),width=canvas.clientWidth,height=canvas.clientHeight;
   for(let y=20;y<height-20;y+=5)for(let x=20;x<width-20;x+=5){
    const point=[x,y];const f=map.queryRenderedFeatures(point,{layers:['l-national_roads']})[0];
    if(!f)continue;
    map.fire('click',{point: new maplibregl.Point(x,y),lngLat:map.unproject(point),originalEvent:{}});return f.properties.osm_id;
   }
   return null;
  });
  assert.ok(selected,'no selectable road on map');
  await page.waitForFunction(id=>Array.from(document.querySelectorAll('.maplibregl-popup-content')).some(el=>el.textContent.includes('OSM way '+id)),selected,{timeout:10000});
  assert.equal(await page.locator('.maplibregl-canvas').count(),1);
  await toggle(false);
  await page.waitForFunction(()=>document.querySelector('#satnav-compact').satnavSurvey.getMap().getSource('src-national_roads').serialize().data.features.length===0,null,{timeout:10000});
 }
 const after=await page.evaluate(ids=>{const map=document.querySelector('#satnav-compact').satnavSurvey.getMap();return ids.map(id=>[id,!!map.getLayer('l-'+id),map.getLayoutProperty('l-'+id,'visibility'),document.querySelector('#scada-ui-container input[data-layer-id="'+id+'"]').checked])},oldIds);
 assert.deepEqual(after,baseline);
}finally{await browser.close()}
