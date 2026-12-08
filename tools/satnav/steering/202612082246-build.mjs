import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha=b=>createHash('sha256').update(b).digest('hex');
let s=readFileSync('atlas/modules/202612082107-circular-steering.js','utf8');
assert.equal(sha(s),'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');
for(const {old,replacement} of JSON.parse(readFileSync('tools/satnav/steering/202612082246-edits.json','utf8'))){assert.equal(s.split(old).length,2);s=s.replace(old,()=>replacement);}
assert.equal(sha(s),'c41c7f9fc38d2cad7cf78c6f340346ed2c795ec60a63427658c8cf914a5262b2');
assert.equal(s,readFileSync('atlas/modules/202612082246-classic-compass.js','utf8'));
if(process.argv[2])writeFileSync(process.argv[2],s,{flag:'wx'});
console.log('PASS exact source reproduction');
