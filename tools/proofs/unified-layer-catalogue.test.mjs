import {createLayerCatalogue,normalizeLayerText} from '../../atlas/modules/unified-layer-catalogue.mjs';

function runCatalogueChecks(createLayerCatalogue,normalizeLayerText) {
  let checks=0;
  function eq(actual,expected,message) {
    checks++;
    if(JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error(`${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  }
  function throws(fn,message) {checks++;let caught=false;try{fn()}catch{caught=true}if(!caught)throw new Error(message);}
  const id = r => r.rows.map(x=>x.id);
  const selected = new Set(['secondary']);
  const catalogue=createLayerCatalogue([
    {id:'secondary',label:'UKPN secondary substations',voltage:'11 kV',aliases:['UK Power Networks'],category:'Distribution'},
    {id:'11kv',label:'11kV network',voltage:'11000 V',category:'Distribution'},
    {id:'solar',label:'Solar farms',category:'Renewables'},
    {id:'tx',label:'400 kV transmission',category:'Transmission'},
    {id:'a',label:'Same name'},{id:'b',label:'Same name'}
  ]);
  eq(normalizeLayerText(' 11 kV / 11000 V / 11kV '),'11kv 11kv 11kv','voltage aliases');
  eq(id(catalogue.search('11000 V')),id(catalogue.search('11kV')),'equivalent voltage searches');
  eq(id(catalogue.search('11 kV')),['11kv','secondary'],'rank');
  eq(id(catalogue.search('UKPN 11kv')),['secondary'],'cross-field tokens');
  eq(id(catalogue.search('uk power networks')),['secondary'],'alias');
  eq(id(catalogue.search('same name')),['a','b'],'deterministic duplicate labels');
  eq(catalogue.search('nonexistent').total,0,'no results');
  eq(id(catalogue.search('',{selectedOnly:true,selectedIds:selected})),['secondary'],'selected-only');
  catalogue.search('solar',{selectedOnly:true,selectedIds:selected});
  eq([...selected],['secondary'],'selection unchanged');
  eq(catalogue.search('',{page:3,pageSize:2}).rows.length,2,'pagination');
  eq(catalogue.search('',{page:4,pageSize:2}).rows.length,0,'out of range page');
  throws(()=>catalogue.search('',{pageSize:101}),'page bound');
  throws(()=>catalogue.register([{id:'x',label:'X'},{id:'x',label:'Y'}]),'duplicate registration');
  throws(()=>catalogue.register([{id:'x',label:'X'},{id:'y',label:''}]),'atomic invalid registration');
  eq(catalogue.size,6,'atomic registration unchanged');
  catalogue.register([{id:'late',label:'Late arrival',operator:'UKPN'}]);
  eq(id(catalogue.search('late')),['late'],'late registration');
  catalogue.register([{id:'late',label:'Renamed'}]);
  eq(catalogue.search('late arrival').total,0,'stale metadata removed');
  eq(id(catalogue.search('renamed')),['late'],'metadata updated');
  eq(catalogue.remove('late'),true,'remove');
  eq(catalogue.search('renamed').total,0,'removed');
  eq(Object.isFrozen(catalogue.search('solar').rows[0]),true,'immutable row');

  // Independent adversarial oracle: complete voltage tokens must never fuzzy-match.
  const voltages=createLayerCatalogue([
    {id:'lv',label:'400 V LV'},
    {id:'4',label:'4 kV'},
    {id:'11',label:'11-kV',operator:'UKPN'},
    {id:'211',label:'211 kV',operator:'UKPN'},
    {id:'33',label:'33 kV'},
    {id:'133',label:'133 kV'},
    {id:'400',label:'400 kV'},
    {id:'1400',label:'1400 kV'},
    {id:'low',label:'0.11 kV'},
    {id:'power',label:'11 kVA transformer'},
    {id:'mixed',label:'33/11 kV substation',voltage:'33 kV / 11 kV'},
    {id:'fraction',label:'333.3 V'}
  ]);
  const sortedIds=q=>id(voltages.search(q)).sort();
  for(const q of ['11 kV','11000 V','11kV','11-kV','11–kV','11 kV.','011.00 kV'])
    eq(sortedIds(q),['11','mixed'],'exact '+q);
  eq(sortedIds('UKPN. 11 kV'),['11'],'mixed punctuation and voltage');
  eq(sortedIds('33 kV'),['33','mixed'],'33 not 133');
  eq(sortedIds('4 kV'),['4'],'4 not 400 V');
  eq(sortedIds('400 kV'),['400'],'400 not 1400 kV');
  eq(sortedIds('400 V'),['lv'],'400 V equivalence');
  eq(sortedIds('.4 kV'),['lv'],'leading decimal');
  eq(sortedIds('0.4kV'),['lv'],'decimal');
  eq(sortedIds('110 V'),['low'],'small decimal');
  eq(sortedIds('0.3333 kV'),['fraction'],'fractional V exact conversion');
  eq(sortedIds('33 kV 11 kV'),['mixed'],'multiple complete voltage constraints');
  eq(sortedIds('transform'),['power'],'ordinary text prefix');
  eq(sortedIds('nsform'),['power'],'ordinary text substring');
  eq(sortedIds('UKPN.'),['11','211'],'trailing punctuation');
  eq(Object.isFrozen(catalogue.search('solar').rows[0].aliases),true,'immutable aliases');
  throws(()=>catalogue.search('',{page:Number.MAX_SAFE_INTEGER,pageSize:100}),'unsafe offset');
  const benchmarks=[];
  for(const n of [1000,5000,10000]){
    const fixture=Array.from({length:n},(_,i)=>({id:`layer-${String(i).padStart(5,'0')}`,label:`Asset ${String(i).padStart(5,'0')}`,category:i%2?'Transmission':'Distribution',operator:i%5?'Other':'UKPN',voltage:i%3?'400 kV':'11 kV',aliases:[`sector ${i%7}`]}));
    const start=Date.now(), index=createLayerCatalogue(fixture), buildMs=Date.now()-start;
    const expected=fixture.filter((_,i)=>i%5===0&&i%3===0).map(x=>x.id);
    const actual=[];
    for(let page=1;page<=Math.ceil(expected.length/100);page++){
      const r=index.search('ukpn 11000v',{page});
      eq(r.total,expected.length,`oracle count ${n}`);
      actual.push(...id(r));
    }
    eq(actual,expected,`oracle identities ${n}`);
    eq(index.search('').total,n,'total');
    eq(index.search('').rows.length,100,'bounded page');
    const times=[];
    const queries=['','ukpn 11kv','distribution','sector 5','400kv','asset 00001','not a real layer'];
    for(let i=0;i<70;i++){const before=Date.now();index.search(queries[i%queries.length]);times.push(Date.now()-before);}
    times.sort((a,b)=>a-b);
    benchmarks.push({entries:n,buildMs,p95QueryMs:times[Math.ceil(times.length*.95)-1],samples:times.length});
  }
  return {checks,benchmarks};
}

console.log(JSON.stringify(runCatalogueChecks(createLayerCatalogue,normalizeLayerText),null,2));
