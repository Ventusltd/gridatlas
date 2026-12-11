// SPDX-License-Identifier: Apache-2.0
import {loadNationalRoads} from './cc001-national-roads-layer.mjs';

// Each window owns one short-lived worker. Once the verified bytes have
// crossed to MapLibre, the producer's decoded records and geometry go away.
self.onmessage=async({data})=>{
 self.onmessage=null;
 try{
  const result=await loadNationalRoads({...data,onProgress:progress=>self.postMessage({progress})});
  const blob=new Blob([JSON.stringify(result.collection)],{type:'application/geo+json'});
  self.postMessage({blob,metrics:{...result.metrics,renderBytes:blob.size}});
 }catch(error){self.postMessage({error:String(error)});}
};
