import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as maths from '../vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import {classifyDirectLeg,directLegGeometry,reconcileNavigationLayers,prepareAssetDestination,rankHigherVoltage} from './convergence-2km.mjs';
import {createWaypointGuidance} from './ordered-convergence-2km.mjs';
import {createDirectWalk} from '../walk/direct-convergence-2km.mjs';
const from = [-0.4,51.55];
const to = metres => maths.destinationPoint(...from,metres/1000,90);
for (const m of [999,1000,1001,1999,2000,2001]) {
  test('direct-leg boundary '+m+' m',()=>{
    const end=to(m), leg=classifyDirectLeg(maths,from,end);
    assert.ok(Math.abs(leg.metres-m)<0.000001);
    assert.equal(leg.status,m<=2000?'ok':'over-limit');
    const g=directLegGeometry(maths,from,end);
    if(m>2000){assert.equal(g,null);return;}
    assert.deepEqual(g.coordinates[0],from);
    assert.deepEqual(g.coordinates.at(-1),end);
    assert.ok(g.coordinates.length<=4);
    for(let i=1;i<g.coordinates.length;i++) assert.ok(maths.distanceKm(...g.coordinates[i-1],...g.coordinates[i])<=1);
  });
}
test('coincident and antimeridian legs are not drawn incorrectly',()=>{
  assert.equal(classifyDirectLeg(maths,from,from).status,'coincident');
  assert.equal(directLegGeometry(maths,from,from),null);
  assert.equal(classifyDirectLeg(maths,[179.999,0],[-179.999,0]).status,'antimeridian');
  assert.equal(directLegGeometry(maths,[179.999,0],[-179.999,0]),null);
});
const compass={fixQuality:()=> 'usable',guide:(fix,target)=>({distanceM:maths.distanceKm(fix.longitude,fix.latitude,...target.coordinates)*1000,accuracyM:fix.accuracyM,bearingDeg:0})};
const fix=(at,timestampMs)=>({longitude:at[0],latitude:at[1],accuracyM:3,timestampMs});
test('2 km ordered leg retains deviation capability and does not falsely arrive',()=>{
  const walk=createWaypointGuidance(maths,compass);
  walk.setRoute([{id:'a',coordinate:from},{id:'b',coordinate:to(2000)}]);
  assert.equal(walk.locate(fix(from,1000),1000).status,'guiding');
  const mid=walk.locate(fix(to(1000),2000),2000);
  assert.equal(mid.status,'guiding');
  assert.equal(mid.deviationAvailable,true);
  assert.ok(Math.abs(mid.distanceM-1000)<0.001);
  assert.equal(walk.locate(fix(to(2000),3000),3000).status,'complete');
});
test('direct single destination rejects 2001 m and permits 2000 m',()=>{
  const walk=createDirectWalk(maths,compass);
  walk.setTargets([{id:'b',coordinate:to(2001)}]);
  assert.equal(walk.locate(fix(from,1000),1000).status,'over-limit');
  walk.setTargets([{id:'b',coordinate:to(2000)}]);
  assert.equal(walk.locate(fix(from,2000),2000).status,'guiding');
});
test('reconcile restores navigation visibility and ordering, then is idempotent',()=>{
  let order=['accuracy','line','gps','secondary','vicinity'],moves=0;
  const visibility={line:'none'};
  const map={getLayer:id=>order.includes(id),getStyle:()=>({layers:order.map(id=>({id}))}),
    getLayoutProperty:id=>visibility[id],setLayoutProperty:(id,k,v)=>visibility[id]=v,
    moveLayer:id=>{moves++;order=order.filter(x=>x!==id).concat(id);}};
  assert.equal(reconcileNavigationLayers(map,['accuracy','line','gps']),true);
  assert.deepEqual(order,['secondary','vicinity','accuracy','line','gps']);
  assert.equal(visibility.line,'visible');
  assert.equal(reconcileNavigationLayers(map,['accuracy','line','gps']),false);
  assert.equal(moves,3);
  order.push('late-11kv');
  assert.equal(reconcileNavigationLayers(map,['accuracy','line','gps']),true);
  assert.deepEqual(order,['secondary','vicinity','late-11kv','accuracy','line','gps']);
});

test('unsupported planned intermediate leg cannot arrive even after a GPS jump',()=>{
  const walk=createDirectWalk(maths,compass);
  walk.setTargets([{id:'a',coordinate:from},{id:'b',coordinate:to(2001)},{id:'c',coordinate:to(2500)}]);
  const first=walk.locate(fix(from,1000),1000);
  assert.equal(first.status,'over-limit');
  assert.equal(first.targetId,'b');
  for(const time of [2000,2000,3000]){
    const receipt=walk.locate(fix(to(2001),time),time);
    assert.equal(receipt.status,'over-limit');
    assert.equal(receipt.targetId,'b');
  }
});
test('multiple valid legs may exceed 2 km in total without false arrival',()=>{
  const walk=createDirectWalk(maths,compass);
  walk.setTargets([{id:'a',coordinate:from},{id:'b',coordinate:to(1500)},{id:'c',coordinate:to(3000)}]);
  assert.equal(walk.locate(fix(from,1000),1000).targetId,'b');
  assert.equal(walk.locate(fix(to(1500),2000),2000).targetId,'c');
  assert.equal(walk.locate(fix(to(3000),3000),3000).status,'complete');
});
test('over-limit GPS sample rejects an older apparent arrival',()=>{
  const walk=createDirectWalk(maths,compass);
  walk.setTargets([{id:'b',coordinate:to(2001)}]);
  assert.equal(walk.locate(fix(from,2000),2000).status,'over-limit');
  assert.equal(walk.locate(fix(to(2001),1000),2000).status,'waiting');
  assert.equal(walk.locate(fix(to(2001),3000),3000).status,'complete');
});

test('asset destination requires fresh active GPS and preserves input',()=>{
  const sample=fix(from,1000), at=to(2000);
  const before=JSON.stringify({sample,at});
  for(const quality of ['stale','poor','missing']) assert.equal(prepareAssetDestination(maths,sample,at,true,quality).ok,false);
  assert.equal(prepareAssetDestination(maths,sample,at,false,'usable').ok,false);
  assert.equal(prepareAssetDestination(maths,sample,[181,0],true,'usable').ok,false);
  assert.equal(prepareAssetDestination(maths,sample,from,true,'usable').ok,false);
  assert.equal(prepareAssetDestination(maths,sample,to(2001),true,'usable').ok,false);
  const selected=prepareAssetDestination(maths,sample,at,true,'usable');
  assert.equal(selected.ok,true);
  assert.deepEqual(selected.coordinates,[from,at]);
  assert.notEqual(selected.coordinates[1],at);
  assert.equal(JSON.stringify({sample,at}),before);
});
test('higher voltage ranking uses supplied calculator and filters invalid or low voltage nodes',()=>{
  const nodes=[{name:'far',at:to(1800),kv:[132]},{name:'near',at:to(300),kv:[11,33]},
    {name:'secondary',at:to(100),kv:[11]},{name:'bad',at:[Infinity,0],kv:[400]},
    {name:'same',at:from,kv:[33]},{name:'other',at:to(800),kv:[66]}];
  let calls=0;
  const ranked=rankHigherVoltage(nodes,from,(...p)=>{calls++;return maths.distanceKm(...p)},33,2);
  assert.deepEqual(ranked.map(x=>x.name),['near','other']);
  assert.equal(ranked[0].kv,33);
  assert.equal(calls,4);
  assert.deepEqual(rankHigherVoltage(null,from,maths.distanceKm),[]);
  assert.deepEqual(rankHigherVoltage(nodes,[181,0],maths.distanceKm),[]);
});

import vm from 'node:vm';
import {buildSecondaryVicinity} from './secondary-vicinity.mjs';
test('secondary Vicinity derives from immutable source pins and preserves the existing project entry',()=>{
  const {engine,focus}=buildSecondaryVicinity();
  assert.match(engine,/openProjectVicinity,openSecondaryVicinity/);
  assert.match(focus,/UKPN secondary \(origin\)/);
  assert.match(engine,/UKPN transformer register/);
  assert.match(engine,/CC BY 4\.0/);
  assert.doesNotThrow(()=>new vm.Script(engine));
  assert.doesNotThrow(()=>new vm.Script(focus));
});
test('secondary Vicinity accepts only the actual selected UKPN source feature and preserves map camera',()=>{
  const {engine}=buildSecondaryVicinity();
  const start=engine.indexOf('function openSecondaryVicinity(');
  const end=engine.indexOf('function initProjectSwipe(',start);
  assert.ok(start>=0&&end>start);
  const calls=[], at=[-0.4,51.55];
  const map={getSource:id=>id==='src-ukpn_secondary'?{serialize:()=>({data:{features:[{id:'UKPN-A',geometry:{type:'Point',coordinates:at}}]}})}:null,
    getCenter:()=>({lng:-0.5,lat:51.6}),getZoom:()=>16};
  const context={mh:()=>map,NS:{gridScope:{scope:()=>[]}},W:{__GRIDATLAS_NEON_LINKS__:{enableSubstationLayer:()=>{}}},
    dcc:(...args)=>calls.push(args)};
  vm.createContext(context);
  vm.runInContext(engine.slice(start,end),context);
  const open=context.openSecondaryVicinity;
  for(const input of [null,{}, {site:'',at},{site:'made-up',at},{site:'UKPN-A',at:[-0.3,51.55]},{site:'UKPN-A',at:[Infinity,51.55]}]) assert.equal(open(input),false);
  assert.equal(calls.length,0);
  assert.equal(open({site:'UKPN-A',at}),true);
  assert.equal(calls.length,1);
  const [usedMap,record,,options]=calls[0];
  assert.equal(usedMap,map);
  assert.equal(record.p.id,'ukpn:UKPN-A');
  assert.equal(record.p.site_id,'UKPN-A');
  assert.equal(record.p.origin_kind,'ukpn-secondary');
  assert.equal('repd_ref' in record.p,false);
  assert.deepEqual(JSON.parse(JSON.stringify(options.cam)),{center:[-0.5,51.6],zoom:16});
  assert.notEqual(record.a,at);
});
