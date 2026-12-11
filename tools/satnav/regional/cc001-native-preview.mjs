// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';

const atlas = new URL('../../../atlas/', import.meta.url);
const name = 'cc001-national-satnav-preview';
const preview = new URL('v/' + name + '/', atlas);
const readText = async url => (await readFile(url, 'utf8')).replace(/\r\n/g, '\n');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

const current = JSON.parse(await readText(new URL('current.json', atlas)));
const active = current.cartridges.find(({id}) => id === 'satnav-start-walk');
const source = await readText(new URL(active.path, atlas));
assert.equal(sha256(source), active.sha256, 'The source cartridge must match the live manifest');

function replaceOnce(body, before, after) {
  assert.equal(body.split(before).length, 2, 'The native walking seam changed');
  return body.replace(before, after);
}

const configured = replaceOnce(source,
  `    const pilot = new URLSearchParams(location.search).get('routing-pilot') === 'oxford';
    const provider = pilot ? createSnapshotProvider({maths:api.maths}) : null;
    const unsupported = () => mode.value !== 'direct' && !(routed() && provider);`,
  `    const parameters = new URLSearchParams(location.search);
    const pilot = parameters.get('routing-pilot');
    const crs = parameters.get('cc001-crs') ?? 'EPSG:27700';
    const national = pilot === 'cc001' && ['EPSG:27700', 'EPSG:2157'].includes(crs);
    let cc001;
    const provider = national ? async request => {
      const {createCc001WalkingPilot} = await import(new URL('tools/satnav/regional/cc001-walking-pilot.mjs',root));
      request.signal?.throwIfAborted();
      cc001 ??= createCc001WalkingPilot(crs);
      return cc001(request);
    } : pilot === 'oxford' ? createSnapshotProvider({maths:api.maths}) : null;
    const unsupported = () => mode.value !== 'direct' && !(routed() && provider && (!national || mode.value === 'walking'));`);

const labelled = replaceOnce(configured,
  `+' · Oxford pilot · '+snapshot.attribution;`,
  `+(national ? ' · CC-001 walking pilot · OpenStreetMap contributors · ODbL 1.0 · coverage and access unverified' : ' · Oxford pilot · '+snapshot.attribution);`);

// The live cartridge is immutable; adapt only the generated national preview.
const walk = replaceOnce(labelled,
  `      if(!recovery.snapshot().active)recovery.start();
      recovery.ingest(sample);`,
  `      if(!recovery.snapshot().active)recovery.start(sample);
      else recovery.ingest(sample);`);

const relative = path => {
  assert.ok(path.startsWith('./'), 'The preview expects an Atlas-relative path');
  return '../../' + path.slice(2);
};
const filename = 'cc001-walk.js';
current.shell.index = relative(current.shell.index);
current.shell.base = relative(current.shell.base);
for (const cartridge of current.cartridges) cartridge.path = relative(cartridge.path);
Object.assign(active, {path: './' + filename, bytes: Buffer.byteLength(walk), sha256: sha256(walk)});
current.composition_id = name;
current.composition_version = name;
current.live_route = '/gridatlas/atlas/v/' + name + '/';
delete current.composition_manifest;

await mkdir(preview, {recursive: true});
await writeFile(new URL('index.html', preview), await readText(new URL('index.html', atlas)));
await writeFile(new URL(filename, preview), walk);
await writeFile(new URL('current.json', preview), JSON.stringify(current, null, 1) + '\n');
console.log('/atlas/v/' + name + '/?routing-pilot=cc001');
