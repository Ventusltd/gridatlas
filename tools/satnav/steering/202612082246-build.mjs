import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
let s=readFileSync('atlas/modules/202612082107-circular-steering.js','utf8');
assert.equal(sha(s),'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');
for(const {old,replacement} of JSON.parse(readFileSync('tools/satnav/steering/202612082246-edits.json','utf8'))){assert.equal(s.split(old).length,2);s=s.replace(old,()=>replacement);}
assert.equal(sha(s),'dffacb87e709d737fff84757be0d0f0297dc6789b1023a3353ad5d1c8f76f7f4');
if(process.argv[2])writeFileSync(process.argv[2],s,{flag:'wx'});
else assert.equal(s,readFileSync('atlas/modules/202612082246-classic-compass.js','utf8'));
console.log('PASS exact source reproduction');
