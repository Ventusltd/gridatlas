import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transferSelectedSecondary} from './selected-secondary.mjs';
test('selected secondary uses exact coordinate and existing transfer',()=>{let received;const at=[-0.1,51.5];const r=transferSelectedSecondary({current:()=>true,selectedOrigin:()=>at,site:'SYNTHETIC',transfer:h=>{received=h;return {ok:true};}});assert.equal(r.ok,true);assert.deepEqual(received,{at,label:'UKPN SYNTHETIC'});assert.notEqual(received.at,at);});
test('stale or missing card cannot mutate plan',()=>{const transfer=()=>assert.fail('unexpected transfer');assert.equal(transferSelectedSecondary({current:()=>false,selectedOrigin:()=>[0,0],site:'X',transfer}).ok,false);assert.equal(transferSelectedSecondary({current:()=>true,selectedOrigin:()=>null,site:'X',transfer}).ok,false);});
test('existing destination refusal preserved',()=>{const refusal={ok:false,reason:'Start GPS'};assert.equal(transferSelectedSecondary({current:()=>true,selectedOrigin:()=>[0,0],site:'X',transfer:()=>refusal}),refusal);});
test('camera wires direct secondary button to canonical transfer',()=>{const name=process.env.KUIPER_BASELINE==='1'?'202612041613-kuiper-r02-camera.js':'kuiper-g2-r02-camera.js';const src=readFileSync(new URL('../../../atlas/modules/'+name,import.meta.url),'utf8');assert.match(src,/button\('Use selected substation as destination'/);assert.match(src,/transfer: handle => panel\.satnavSurvey\.transferSearchDestination\(handle\)/);});
