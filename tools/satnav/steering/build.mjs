import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const source='atlas/modules/202612040126-orient17a-compass.js';
const editPath='tools/satnav/steering/202612082107-edits.json';
const raw=readFileSync(source);
assert.equal(createHash('sha256').update(raw).digest('hex'),'9155bd84ea52529e861e399c83d353932905608d87921c02b8a75f29da3a059f');
const lines=raw.toString('utf8').split('\n'), edits=JSON.parse(readFileSync(editPath,'utf8'));
for(const e of edits.slice().reverse()){assert.deepEqual(lines.slice(e.at,e.at+e.remove.length),e.remove);lines.splice(e.at,e.remove.length,...e.insert);}
const result=lines.join('\n');
assert.equal(createHash('sha256').update(result).digest('hex'),'6769255fdb00abb970cc69a1e1e292b4d95676f0af21108045e9d0e81ebece27');
assert(process.argv[2],'output path required');writeFileSync(process.argv[2],result,{flag:'wx'});
