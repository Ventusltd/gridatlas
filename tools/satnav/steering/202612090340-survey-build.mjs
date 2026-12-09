import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
let s=readFileSync('atlas/modules/202612040110-orient17b-walk.js','utf8');
assert.equal(sha(s),'48156ea8d0dfdc5e18297e998400eaea2269c9bf122054d608b9e4ce6f28376d');
for(const {old,replacement} of JSON.parse(readFileSync('tools/satnav/steering/202612090340-survey-edits.json','utf8'))){assert.equal(s.split(old).length,2);s=s.replace(old,()=>replacement);}
assert.equal(sha(s),'ebca4a3a36c12c6928b80d1900cb1e93733fde838910ca98b6ec9294796baf90');
if(process.argv[2])writeFileSync(process.argv[2],s,{flag:'wx'});
else assert.equal(s,readFileSync('atlas/modules/202612090340-local-survey-walk.js','utf8'));
console.log('PASS exact local survey source reproduction');
