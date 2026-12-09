import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
let s=readFileSync('atlas/modules/202612082107-circular-steering.js','utf8');
assert.equal(sha(s),'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');
for(const {old,replacement} of JSON.parse(readFileSync('tools/satnav/steering/202612091105-edits.json','utf8'))){assert.equal(s.split(old).length,2);s=s.replace(old,()=>replacement);}
assert.equal(sha(s),'91feb4f570ed1194d0428d9f42a2076c064cb7011a2d362b6add09daa7031ec5');
if(process.argv[2])writeFileSync(process.argv[2],s,{flag:'wx'});
else assert.equal(s,readFileSync('atlas/modules/202612091105-quiet-dark-compass.js','utf8'));
console.log('PASS exact quiet dark compass reproduction');
