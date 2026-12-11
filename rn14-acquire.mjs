import {openCc001Federation} from './tools/satnav/regional/cc001-federation-provider.mjs';
const manifest={url:'https://raw.githubusercontent.com/Ventusltd/data-federation-map-for-globalgrid2050-all-repos/71025d235b72c3382b08753cff373a7007263dc1/data/federation_map/datasets/cc001-roads/generation=a9e6816c7a20/manifest.json',bytes:65138,sha256:'f8f374d3c04bfa97b3b3f1c63522b36ea4579b08080da4ea920709d79c18b48e'};
import {writeFile,mkdir} from 'node:fs/promises';
const crypto = await import('node:crypto');
const out = process.argv[2] ?? './rn14-data';
await mkdir(out,{recursive:true});
const f=await openCc001Federation({manifest});
const crs='EPSG:27700';
for(const i of [258,259])for(const j of [87,88]){
 const p=await f.planWindow({crs,center:[i*2048+1024,j*2048+1024],width:2047.998});
 if(p.missingCells.length||p.affectedCells.length||p.cells.length!==1)throw Error('bad footprint');
 for await(const c of f.readCells(p)){
 const data=JSON.stringify(c.records.map(({record_type,osm_id,record_json})=>({record_type,osm_id,record_json})));
 const files=c.parts.map(({sha256,bytes,url,path})=>({sha256,bytes,url,path}));
 const dest={i,j,bytes:p.bytes,files,sha256:crypto.createHash('sha256').update(data).digest('hex'),rows:c.records.length};
 await writeFile(out+'/'+i+'-'+j+'.json',data);
 await writeFile(out+'/'+i+'-'+j+'.meta.json',JSON.stringify(dest,null,2));
 console.log(dest.i,dest.j,dest.bytes,dest.rows,dest.sha256);
 }
}
