import fs from 'node:fs';
import vm from 'node:vm';
const out=process.argv[process.argv.indexOf('--out')+1];
if(!process.argv.includes('--out')||!out)throw Error('usage: build.mjs --out PATH');
const source=fs.readFileSync(new URL('./src/202612010912-native-layer.js',import.meta.url));
new vm.Script(source.toString('utf8'));
fs.writeFileSync(out,source,{flag:'wx'});
