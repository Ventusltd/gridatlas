// G201-06: independent acceptance oracle; run with Node, no browser or network.
import assert from 'node:assert/strict';
let networkCalls = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = () => { networkCalls++; throw new Error('Metadata search attempted a download'); };
const {createLayerCatalogue} = await import('../../atlas/modules/unified-layer-catalogue.mjs');
const failures = [];
let passed = 0;
function check(name, fn) {
  try { fn(); passed++; } catch (error) { failures.push({name, message:error.message}); }
}
const fixture = [
  {id:'engine:11',label:'UKPN 11 kV',voltage:'11 kV',aliases:['UK Power Networks']},
  {id:'engine:211',label:'UKPN 211 kV',voltage:'211 kV'},
  {id:'engine:33',label:'33 kV distribution',voltage:'33 kV'},
  {id:'engine:133',label:'133 kV distribution',voltage:'133 kV'},
  {id:'engine:4',label:'4 kV transformer',voltage:'4 kV'},
  {id:'engine:lv',label:'400 V transformer',voltage:'400 V'},
  {id:'engine:low',label:'0.11 kV',voltage:'0.11 kV'},
  {id:'engine:hyphen',label:'11-kV feeder'},
  {id:'engine:kva',label:'11 kVA transformer'},
  {id:'engine:400',label:'400-kV transmission'},
  {id:'engine:1400',label:'1400 kV transmission'},
  {id:'pipeline:11',label:'Pipeline news',aliases:['UKPN']}
];
const index = createLayerCatalogue(fixture);
const ids = (q, options) => index.search(q,options).rows.map(r=>r.id).sort();
const expect = (q, expected) => check('query '+q,()=>assert.deepEqual(ids(q),expected.slice().sort()));
expect('33 kV',['engine:33']);
expect('11 kV',['engine:11','engine:hyphen']);
expect('11000 V',['engine:11','engine:hyphen']);
expect('11-kV',['engine:11','engine:hyphen']);
expect('UKPN 11 kV',['engine:11']);
expect('4 kV',['engine:4']);
expect('400 V',['engine:lv']);
expect('0.4 kV',['engine:lv']);
expect('0.11 kV',['engine:low']);
expect('400 kV',['engine:400']);
expect('UKPN.',['engine:11','engine:211','pipeline:11']);
expect('UK Power Networks',['engine:11']);
expect('former',['engine:4','engine:lv','engine:kva']);
check('exact id precedes other ranks',()=>assert.equal(index.search('engine:11').rows[0].id,'engine:11'));
check('selection is live external state, not filtered projection',()=>{
  const selected = new Set(['engine:33','pipeline:11']);
  assert.deepEqual(ids('UKPN',{selectedOnly:true,selectedIds:selected}),['pipeline:11']);
  assert.deepEqual([...selected],['engine:33','pipeline:11']);
  assert.deepEqual(ids('',{selectedOnly:true,selectedIds:selected,pageSize:1,page:2}),['pipeline:11']);
  selected.delete('pipeline:11'); selected.add('engine:211');
  assert.deepEqual(ids('UKPN',{selectedOnly:true,selectedIds:selected}),['engine:211']);
});
check('caller metadata mutation cannot alter indexed aliases',()=>{
  const source={id:'test:immutable',label:'Original',aliases:['Stable']};
  index.register([source]); source.aliases[0]='Changed'; source.label='Changed';
  const row=index.search('Stable').rows[0];
  assert.equal(row.label,'Original'); assert.ok(Object.isFrozen(row.aliases));
  assert.equal(index.search('Changed').total,0);
});
check('10,000 identities are exhaustive and pages are bounded',()=>{
  const rows=Array.from({length:10000},(_,i)=>({id:'engine:'+String(i).padStart(5,'0'),label:'Asset '+String(i).padStart(5,'0')}));
  const large=createLayerCatalogue(rows), seen=new Set();
  for(let page=1;page<=100;page++){
    const result=large.search('',{page}); assert.equal(result.total,10000); assert.equal(result.rows.length,100);
    for(const row of result.rows){assert.ok(!seen.has(row.id));seen.add(row.id);}
  }
  assert.deepEqual([...seen],rows.map(row=>row.id));
  assert.equal(large.search('',{page:101}).rows.length,0);
  assert.throws(()=>large.search('',{pageSize:101}),RangeError);
});
check('zero fetch calls during metadata import, register and search',()=>assert.equal(networkCalls,0));
globalThis.fetch=originalFetch;
console.log(JSON.stringify({passed,failed:failures.length,failures,networkCalls},null,2));
if(failures.length) process.exitCode=1;
