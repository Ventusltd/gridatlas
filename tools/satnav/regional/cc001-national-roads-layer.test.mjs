import test from 'node:test';
import assert from 'node:assert/strict';
import {collectNationalRoads} from './cc001-national-roads-layer.mjs';
const row=(kind,obj)=>({record_type:kind,osm_id:obj.id,record_json:JSON.stringify(obj)});
const records=[row('nodes',{id:'1',lon:-3000,lat:0}),row('nodes',{id:'2',lon:3000,lat:0}),row('ways',{id:'100',nodes:['1','2'],tags:{highway:'footway',name:'Crossing'}})];
const cells=[{i:0,j:0},{i:1,j:0}];
const federation={async planWindow({width}){assert.equal(width,5000);return {bytes:100,cells,missingCells:[],affectedCells:[]}},async *readCells(plan,{order}){for(const c of order(cells))yield {...c,records}}};
const args={federation,crs:'EPSG:27700',center:[0,0],project:(_,p)=>p,unproject:(_,p)=>p};
test('exact clipping, seam deduplication, stable selection ID',async()=>{
 const r=await collectNationalRoads(args);
 assert.equal(r.metrics.features,1);
 assert.equal(r.collection.features[0].id,'way/100');
 assert.deepEqual(r.collection.features[0].geometry.coordinates,[[-2500,0],[2500,0]]);
});
test('transport rejection precedes data reads',async()=>{
 let read=false;
 const bad={...federation,async planWindow(){return {bytes:16000001}},async *readCells(){read=true}};
 await assert.rejects(collectNationalRoads({...args,federation:bad}),/budget/);assert.equal(read,false);
});
test('abort prevents results',async()=>{
 const c=new AbortController();c.abort();
 await assert.rejects(collectNationalRoads({...args,signal:c.signal}),{name:'AbortError'});
});
test('window planning snaps projected centres to the VEDIC millimetre grid',async()=>{
 const real={...federation,async planWindow({center,width}){
  assert.deepEqual(center,[0.123,-0.678]);assert.equal(width,5000);
  return {bytes:100,cells,missingCells:[],affectedCells:[]};
 }};
 await collectNationalRoads({...args,federation:real,center:[0.123456,-0.678411]});
});
test('a later cell can supply an earlier way’s missing reference',async()=>{
 const split={...federation,async *readCells(){
  yield {...cells[0],records:[records[0],records[2]]};
  yield {...cells[1],records:[records[1],records[2]]};
 }};
 const r=await collectNationalRoads({...args,federation:split});
 assert.equal(r.metrics.unresolved,0);
 assert.deepEqual(r.collection.features.map(f=>f.id),['way/100']);
});
test('a later conflicting duplicate fails even after first-cell geometry exists',async()=>{
 const conflict={...federation,async *readCells(){
  yield {...cells[0],records};
  yield {...cells[1],records:[row('nodes',{id:'1',lon:-3100,lat:0})]};
 }};
 await assert.rejects(collectNationalRoads({...args,federation:conflict}),/conflicting record bytes/);
});
