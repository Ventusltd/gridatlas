import assert from 'node:assert/strict';
import {viewportBounds,viewportSQL,includesPoint} from './viewport-query.mjs';
const cases=[[-0.4,51.4,0.1,51.7,0,-0.1,51.5,true],[-0.4,51.4,0.1,51.7,0,0.2,51.5,false],[-0.4,51.4,0.1,51.7,0,-0.4,51.4,true],[-0.4,51.4,0.1,51.7,0,0.1,51.7,true],[-0.4,51.4,0.1,51.7,0.2,0.15,51.5,true],[170,-10,-170,10,0,179,0,true],[170,-10,-170,10,0,-179,0,true],[170,-10,-170,10,0,0,0,false],[359,50,361,53,0,-0.5,51,true],[-180,-90,180,90,0,0,51,true],[-180,-90,180,90,1,179,89,true],[-1,89,1,90,0.5,0,90,true],[-1,-90,1,-89,0.5,0,-90,true],[-1,50,1,51,0,0,52,false]];
for(const [w,s,e,n,p,x,y,expected] of cases) assert.equal(includesPoint(viewportBounds(w,s,e,n,p),x,y),expected);
for(const args of [[NaN,50,1,51],[0,51,1,50],[0,-91,1,50],[0,0,1,91],[0,0,1,2,-1],[0,0,1,2,2]]) assert.throws(()=>viewportSQL(...args),RangeError);
const sql=viewportSQL(-1,50,1,52,0);
assert.ok(sql.includes('ORDER BY feature_index')&&!sql.includes(' LIMIT ')&&sql.includes('TRY_CAST')&&sql.includes('grid_ukpn_secondary.parquet'));
console.log('21 synthetic viewport/query contract checks passed');
