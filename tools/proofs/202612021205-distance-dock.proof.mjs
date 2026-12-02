import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import vm from 'node:vm';
import * as maths from '../satnav/vendor/9698781539e549deaa6ecaa4a2b34610c1f9fd29/vendor/grid-distance-maths/src/geodesy.mjs';
import {classifyDirectLeg,directLegGeometry,prepareAssetDestination} from '../satnav/guidance/convergence-unlimited.mjs';
import {createWaypointGuidance} from '../satnav/guidance/ordered-convergence-unlimited.mjs';
import {createDirectWalk} from '../satnav/walk/direct-convergence-unlimited.mjs';
import {validateDestinationLeg} from '../../atlas/modules/unified-destination-unlimited.mjs';
const root=resolve(import.meta.dirname,'../..'),base='atlas/v/202612021205',read=p=>readFileSync(resolve(root,p));
const j=JSON.parse(read(base+'/current.json')),old=JSON.parse(read('atlas/v/202612020930/current.json')),m=JSON.parse(read('atlas/manifests/202612021205-composition.json'));
assert.equal(j.generation,'202612021205');assert.equal(j.composition_version,'v9.204');assert.deepEqual(j.cartridge_order,old.cartridge_order);
assert.deepEqual(read(base+'/index.html'),read('atlas/v/202612020930/index.html'));
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const c of j.cartridges){const b=read(resolve(root,base,c.path));assert.equal(hash(b),c.sha256,c.id);assert.equal(b.length,c.bytes,c.id);const e=m.cartridges.find(x=>x.id===c.id);assert.equal(resolve(root,base,c.path),resolve(root,'atlas',e.path));assert.equal(c.sha256,e.sha256);if(c.generation==='202612021205')new vm.Script(b.toString());}
for(const c of j.runtime_dependency_pins){const b=read(c.path);assert.equal(hash(b),c.sha256,c.path);assert.equal(b.length,c.bytes,c.path);}
assert.deepEqual(j.runtime_dependency_pins,m.runtime_dependency_pins);
const from=[-0.4,51.55],to=m=>maths.destinationPoint(...from,m/1000,90);
const compass={fixQuality:()=> 'usable',guide:(f,t)=>({distanceM:maths.distanceKm(f.longitude,f.latitude,...t.coordinates)*1000,accuracyM:f.accuracyM,bearingDeg:maths.initialBearingDeg(f.longitude,f.latitude,...t.coordinates)})};
const fix=(at,timestampMs)=>({longitude:at[0],latitude:at[1],accuracyM:3,timestampMs});
for(const metres of [1999,2000,2001,4200,33000,100000,1000000]){
 const at=to(metres);assert.equal(classifyDirectLeg(maths,from,at).status,'ok');
 const line=directLegGeometry(maths,from,at);assert.deepEqual(line.coordinates[0],from);assert.deepEqual(line.coordinates.at(-1),at);assert.ok(line.coordinates.length<=65);
 assert.equal(prepareAssetDestination(maths,fix(from,1000),at,true,'usable').ok,true);
 assert.equal(validateDestinationLeg(from,at,(a,b)=>maths.distanceKm(...a,...b)).ok,true);
 const w=createDirectWalk(maths,compass);w.setTargets([{id:'to',coordinate:at}]);
 assert.equal(w.locate(fix(from,1000),1000).status,'guiding');assert.equal(w.locate(fix(at,2000),2000).status,'complete');
 const r=createWaypointGuidance(maths,compass);r.setRoute([{id:'from',coordinate:from},{id:'to',coordinate:at}]);
 assert.equal(r.locate(fix(from,1000),1000).status,'guiding');assert.equal(r.locate(fix(at,2000),2000).status,'complete');
}
assert.equal(prepareAssetDestination(maths,fix(from,1000),to(4200),true,'poor').ok,false);
assert.equal(prepareAssetDestination(maths,fix(from,1000),[181,0],true,'usable').ok,false);
assert.equal(validateDestinationLeg(from,[181,0],()=>1).ok,false);
assert.equal(directLegGeometry(maths,[179.999,0],[-179.999,0]),null);
console.log('PASS: 7 distances through 1000 km, drawing, direct/ordered guidance, asset/search transfer, GPS and coordinate guards, pinned composition');
