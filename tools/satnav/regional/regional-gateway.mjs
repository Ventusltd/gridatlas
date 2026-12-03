// SPDX-License-Identifier: Apache-2.0
// Loopback-only private upstream gateway. Deploy behind a controlled same-origin HTTPS reverse proxy.
// Reverse proxy must disable request-body/query logging and enforce rate limits/auth as appropriate.
import {createServer} from 'node:http';
const graph=process.env.GRIDATLAS_GRAPH_REVISION, upstream=new URL(process.env.VALHALLA_LOOPBACK??'http://127.0.0.1:8002'), site=process.env.GRIDATLAS_SITE_ORIGIN;
if(!/^[a-f0-9]{64}$/.test(graph??'')||upstream.protocol!=='http:'||upstream.hostname!=='127.0.0.1'||upstream.pathname!=='/'||upstream.search||upstream.hash||upstream.username||upstream.password||!site||!['https:','http:'].includes(new URL(site).protocol)||new URL(site).origin!==site)throw Error('Invalid deployment configuration');
let inflight=0;
function send(res,status,body){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-GridAtlas-Graph-Revision':graph});res.end(body);}
const server=createServer(async(req,res)=>{
 if(req.method!=='POST'||req.url!=='/satnav-routing/route'||req.headers.origin!==site||!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')){send(res,403,'{"error":"request rejected"}');return;}
 if(inflight>=4){send(res,429,'{"error":"busy"}');return;}
 inflight++;
 const abort=new AbortController();const timer=setTimeout(()=>abort.abort(),6500);
 res.on('close',()=>abort.abort());
 try{
  let n=0;const chunks=[];
  for await(const part of req){n+=part.length;if(n>4096){send(res,413,'{"error":"oversize"}');return;}chunks.push(part);}
  const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const mode=obj.costing;
  const loc=obj.locations;
  if(!['pedestrian','auto'].includes(mode)||!Array.isArray(loc)||loc.length!==2||!loc.every(p=>Number.isFinite(p?.lon)&&Number.isFinite(p?.lat)&&p.lon>=-.6&&p.lon<=.4&&p.lat>=51.2&&p.lat<=51.8)){send(res,422,'{"error":"unsupported location or mode"}');return;}
  const shortest=obj.costing_options?.[mode]?.shortest===true;
  // Reconstruct from allowlisted fields: no arbitrary costing, ignore_access, or external locations.
  const payload={locations:loc.map(({lon,lat})=>({lon,lat,radius:15,search_cutoff:15})),costing:mode,units:'kilometers',costing_options:{[mode]:shortest?{shortest:true,disable_hierarchy_pruning:true}:{}},directions_type:'instructions'};
  const reply=await fetch(new URL('/route',upstream),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:abort.signal,redirect:'error'});
  if(!reply.ok){send(res,reply.status>=500?503:422,'{"error":"route unavailable"}');return;}
  const reader=reply.body.getReader();const data=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4_000_000){await reader.cancel();send(res,502,'{"error":"route too large"}');return;}data.push(Buffer.from(value));}}finally{reader.releaseLock();}
  send(res,200,Buffer.concat(data));
 }catch{if(!res.headersSent)send(res,503,'{"error":"route unavailable"}');}
 finally{clearTimeout(timer);inflight--;}
});
server.requestTimeout=8000;server.headersTimeout=5000;server.maxHeadersCount=30;
server.listen(Number(process.env.GATEWAY_PORT??8003),'127.0.0.1');
