// CC001-ROAD-A06 — isolated native consumer seam; not a live cartridge.
// A03/A04/A05 interfaces pinned in the Neural Link handover. No network,
// map, GPS, runtime creation, cache or routing engine in this module.
// Coverage and temporary reservation are explicit integration dependencies.

export function validateRoadReceipt(receipt) {
  const require = (condition, message) => { if (!condition) throw new Error(message); };
  const string = value => typeof value === "string" && value.trim().length > 0;
  const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
  const integer = value => Number.isSafeInteger(value);
  require(receipt && typeof receipt === "object", "missing receipt");
  for (const field of ["dataset", "revision", "source_timestamp", "attribution", "licence"]) require(string(receipt[field]), `invalid ${field}`);
  require(Number.isFinite(Date.parse(receipt.source_timestamp)), "invalid source timestamp");
  require(receipt.crs === "EPSG:27700" && receipt.pitch_m === 2048 &&
    Array.isArray(receipt.origin) && receipt.origin.length === 2 && receipt.origin.every(n => n === 0), "unsupported physical grid");
  const i = receipt.tile_i, j = receipt.tile_j;
  require(integer(i) && integer(j) && [i,j,i+1,j+1].every(n => integer(n * 2048)), "invalid tile indices");
  const bounds = [i*2048,j*2048,(i+1)*2048,(j+1)*2048];
  require(Array.isArray(receipt.bounds_projected) && receipt.bounds_projected.length === 4 &&
    bounds.every((n,k) => n === receipt.bounds_projected[k]), "wrong tile bounds");
  require(digest(receipt.source_sha256), "invalid source digest");
  const kinds = ["nodes","ways","relations"];
  require(receipt.counts && Object.keys(receipt.counts).length === 3 &&
    kinds.every(k => integer(receipt.counts[k]) && receipt.counts[k] >= 0), "invalid source counts");
  const rows = kinds.reduce((n,k) => n + receipt.counts[k],0);
  require(integer(rows), "row count overflow");
  if (receipt.status === "verified-empty") {
    require(rows === 0 && receipt.parquet == null && string(receipt.coverage_evidence), "invalid empty receipt");
    return Object.freeze({kind:"empty",dataset:receipt.dataset,revision:receipt.revision,i,j,rows,counts:Object.freeze({...receipt.counts})});
  }
  const part = receipt.parquet;
  require(receipt.status === "published-candidate" && part && rows > 0, "not a packed candidate");
  require(part.rows === rows && part.tile_i === i && part.tile_j === j, "packed tile identity/count mismatch");
  require(part.duckdb === "1.3.2" && part.compression === "ZSTD", "unsupported converter");
  require(integer(part.bytes) && part.bytes > 0 && digest(part.sha256) && digest(part.source_sha256), "invalid packed bytes receipt");
  require(typeof part.file === "string" && /^[A-Za-z0-9_.-]+\.parquet$/.test(part.file) && !part.file.startsWith("."), "unsafe file name");
  return Object.freeze({kind:"packed",dataset:receipt.dataset,revision:receipt.revision,i,j,rows,counts:Object.freeze({...receipt.counts}),
    bytes:part.bytes,sha256:part.sha256,sourceSha256:part.source_sha256});
}

export function parseRoadRows(rows, receipt, {maxJsonChars, maxRows}) {
  const require = (condition,message) => { if (!condition) throw new Error(message); };
  const validId = value => typeof value === "string" && /^[1-9][0-9]*$/.test(value);
  require(Number.isSafeInteger(maxRows) && maxRows > 0 && Number.isSafeInteger(maxJsonChars) && maxJsonChars > 0,"explicit decode limits required");
  require(Array.isArray(rows) && rows.length === receipt.rows && rows.length <= maxRows,"decoded row count mismatch or budget exceeded");
  const source = {nodes:[],ways:[],relations:[]};
  const ids = {nodes:new Set(),ways:new Set(),relations:new Set()};
  const ordinals = {nodes:new Set(),ways:new Set(),relations:new Set()};
  let chars = 0;
  for (const row of rows) {
    const kind = row.record_type;
    require(Object.hasOwn(source,kind),"unknown record type");
    require(validId(row.osm_id),"invalid string OSM ID");
    require(row.tile_i === receipt.i && row.tile_j === receipt.j,"row belongs to different tile");
    const rawOrdinal = row.source_ordinal;
    require(typeof rawOrdinal === "number" || typeof rawOrdinal === "bigint","invalid source ordinal type");
    const ordinal = Number(rawOrdinal);
    require(Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal < receipt.counts[kind],"invalid source ordinal");
    require(!ids[kind].has(row.osm_id) && !ordinals[kind].has(ordinal),"duplicate source ID or ordinal");
    require(typeof row.record_json === "string","missing record JSON");
    chars += row.record_json.length;
    require(Number.isSafeInteger(chars) && chars <= maxJsonChars,"decoded JSON budget exceeded");
    const record = JSON.parse(row.record_json);
    require(record && typeof record === "object" && !Array.isArray(record) && record.id === row.osm_id,"record/row ID mismatch");
    if (kind === "nodes") {
      require(Number.isFinite(record.lat) && Math.abs(record.lat) <= 90 &&
        Number.isFinite(record.lon) && Math.abs(record.lon) <= 180,"invalid node coordinates");
    } else if (kind === "ways") {
      require(Array.isArray(record.nodes) && record.nodes.length >= 2 && record.nodes.every(validId),"invalid ordered way nodes");
    } else {
      require(Array.isArray(record.members) && record.members.every(m => m && ["node","way","relation"].includes(m.type) && validId(m.ref) && typeof m.role === "string"),"invalid relation members");
    }
    if (record.tags !== undefined) require(record.tags && typeof record.tags === "object" && !Array.isArray(record.tags) &&
      Object.values(record.tags).every(v => typeof v === "string"),"invalid OSM tags");
    ids[kind].add(row.osm_id);
    ordinals[kind].add(ordinal);
    source[kind].push({ordinal,record});
  }
  for (const kind of Object.keys(source)) {
    require(source[kind].length === receipt.counts[kind],"per-kind count mismatch");
    source[kind] = source[kind].sort((a,b)=>a.ordinal-b.ordinal).map(x=>x.record);
  }
  return {source,decodedJsonChars:chars,rows:rows.length};
}

export async function decodeBorrowedRoadTile({memory,consumer,key,receipt,runtime,reserve,limits,signal,crypto=globalThis.crypto}) {
  const abort = () => {if(signal?.aborted) throw new DOMException("Aborted","AbortError");};
  abort();
  const packed = validateRoadReceipt(receipt);
  if(packed.kind!=="packed") throw new Error("empty coverage must be independently authenticated");
  if(!limits || !Number.isSafeInteger(limits.maxRows) || limits.maxRows < packed.rows ||
     !Number.isSafeInteger(limits.maxJsonChars) || limits.maxJsonChars <= 0) throw new Error("decode limits insufficient");
  const reserveWorking = typeof reserve==="function" ? reserve : typeof memory?.reserveAuxiliary==="function" ?
    ({consumer,estimatedBytes})=>memory.reserveAuxiliary(consumer,{bytes:estimatedBytes,kind:"road-decode"}) : null;
  if(!reserveWorking) throw new Error("shared temporary resource reservation required");
  if(!memory || typeof memory.borrow!=="function" || typeof consumer!=="string" || !consumer || typeof key!=="string" || !key) throw new Error("invalid shared memory interface");
  if(!runtime?.promise) throw new Error("existing shared runtime unavailable");
  // An admission estimate, not a browser-process measurement. Reservation ownership
  // includes returned source until the consumer releases it. No private cache.
  const estimate = packed.bytes*3 + limits.maxJsonChars*2 + packed.rows*256 + 65536;
  if(!Number.isSafeInteger(estimate)) throw new Error("reservation overflow");
  const lease = reserveWorking({consumer,key,rawBytes:packed.bytes,estimatedBytes:estimate,classification:"estimated temporary and decoded working set"});
  if(!lease || typeof lease.release!=="function") throw new Error("temporary reservation denied");
  let owned, database, connection, filename, registered=false, retained=false;
  const errors=[];
  let decoded;
  try {
    abort();
    let called=0;
    const borrowed=memory.borrow(consumer,key,bytes=>{
      if(++called!==1 || !(bytes instanceof Uint8Array) || bytes.byteLength!==packed.bytes) throw new Error("invalid admitted bytes");
      owned=new Uint8Array(bytes);
    });
    if(borrowed!==true || called!==1 || !owned) throw new Error("partition not admitted");
    const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",owned))].map(n=>n.toString(16).padStart(2,"0")).join("");
    if(digest!==packed.sha256) throw new Error("partition digest mismatch");
    abort();
    ({database}=await runtime.promise);
    abort();
    filename=`cc001_road_${crypto.randomUUID().replaceAll("-","")}.parquet`;
    if(!/^cc001_road_[a-f0-9]{32}\.parquet$/.test(filename)) throw new Error("unsafe temporary filename");
    // Never call read_parquet on the remote URL. Register the exact verified bytes.
    await database.registerFileBuffer(filename,owned);
    registered=true;
    owned=undefined;
    abort();
    connection=await database.connect();
    abort();
    // Bound materialisation before fetching record JSON; check row count and
    // character budget without returning the whole dataset to JavaScript.
    const summary=await connection.query(`SELECT count(*) AS rows, coalesce(sum(length(record_json)),0) AS chars FROM read_parquet('${filename}')`);
    const summaryRows=summary.toArray();
    const first=summaryRows[0]?.toJSON?.()??summaryRows[0];
    if(summaryRows.length!==1 || Number(first?.rows)!==packed.rows || !Number.isSafeInteger(Number(first?.chars)) || Number(first.chars)>limits.maxJsonChars) throw new Error("Parquet preflight budget/count mismatch");
    abort();
    const table=await connection.query(`SELECT record_type,osm_id,source_ordinal,tile_i,tile_j,record_json FROM read_parquet('${filename}') ORDER BY record_type,source_ordinal`);
    abort();
    const rows=table.toArray().map(r=>r.toJSON?.()??r);
    decoded=parseRoadRows(rows,packed,limits);
    abort();
  } catch(error) {
    errors.push(error);
  } finally {
    owned=undefined;
    if(connection) try {await connection.close();} catch(error){errors.push(error);}
    if(registered) try {await database.dropFile(filename);} catch(error){errors.push(error);}
    if(!errors.length && decoded && !signal?.aborted) retained=true;
    if(!retained) try {lease.release();} catch(error){errors.push(error);}
  }
  if(errors.length===1) throw errors[0];
  if(errors.length>1) throw new AggregateError(errors,"decode and cleanup failed");
  abort();
  let released=false;
  return {source:decoded.source,rows:decoded.rows,decodedJsonChars:decoded.decodedJsonChars,estimatedBytes:estimate,
    release(){if(!released){released=true;lease.release();}}};
}

export async function withAdmittedRoadRoute({plan,decode,routeAdmitted,compiler,signal}) {
  const unavailable=(reason,detail={})=>({status:"unavailable",reason,...detail});
  if(!plan || typeof plan.dataset!=="string" || !plan.dataset || typeof plan.revision!=="string" || !plan.revision ||
    !Array.isArray(plan.required) || !plan.required.length || new Set(plan.required).size!==plan.required.length ||
    !plan.required.every(k=>typeof k==="string"&&k) || !Array.isArray(plan.tiles)) return unavailable("invalid-plan");
  if(typeof decode!=="function" || typeof routeAdmitted!=="function" || !compiler) return unavailable("inherited interfaces unavailable");
  const byKey=new Map();
  for(const tile of plan.tiles) {
    if(!tile || !plan.required.includes(tile.key))continue;
    if(byKey.has(tile.key))return unavailable("duplicate-tile",{key:tile.key});
    byKey.set(tile.key,tile);
  }
  // No decoding until every required tile is ready and independently coverage-verified.
  // A03 published-candidate alone is NOT proof of complete tile coverage.
  for(const key of plan.required) {
    const tile=byKey.get(key);
    if(!tile || !["ready","empty"].includes(tile.state) || tile.coverageVerified!==true)
      return unavailable("incomplete-admission",{key,state:tile?.state??"missing"});
    if(tile.dataset!==plan.dataset||tile.revision!==plan.revision)return unavailable("mixed-revision",{key});
    // A03 explicitly labels the current real sample partial. A caller boolean
    // cannot upgrade a receipt that lacks separately verified complete scope.
    if(tile.receipt?.coverage!=="complete")return unavailable("incomplete-coverage",{key,coverage:tile.receipt?.coverage??"unknown"});
  }
  const holds=[],tiles=[];
  let result;
  const errors=[];
  try {
    for(const key of plan.required) {
      if(signal?.aborted)throw new DOMException("Aborted","AbortError");
      const tile=byKey.get(key);
      const receipt=validateRoadReceipt(tile.receipt);
      if(receipt.dataset!==plan.dataset||receipt.revision!==plan.revision)throw new Error("receipt revision mismatch");
      if(tile.state==="empty") {
        if(receipt.kind!=="empty")throw new Error("empty state mismatch");
        tiles.push({key,dataset:plan.dataset,revision:plan.revision,state:"empty",verified:true,coverage:"complete",source:{nodes:[],ways:[],relations:[]}});
      } else {
        if(receipt.kind!=="packed")throw new Error("ready state mismatch");
        const decoded=await decode(tile,signal);
        if(!decoded||typeof decoded.release!=="function")throw new Error("missing decoded lease");
        holds.push(decoded);
        tiles.push({key,dataset:plan.dataset,revision:plan.revision,state:"ready",verified:true,coverage:"complete",source:decoded.source});
      }
    }
    if(signal?.aborted)throw new DOMException("Aborted","AbortError");
    // No new graph builder/solver. Route result must be compact and not retain
    // source/graph references; A05 must confirm that contract before deployment.
    result=await routeAdmitted({dataset:plan.dataset,revision:plan.revision,required:plan.required,tiles,start:plan.start,end:plan.end},compiler);
    if(signal?.aborted)throw new DOMException("Aborted","AbortError");
  } catch(error){errors.push(error);}
  finally{
    for(const held of holds.reverse())try{held.release();}catch(error){errors.push(error);}
  }
  if(errors.length)return unavailable("decode-or-route-failed",{errors:errors.map(e=>String(e.message??e))});
  return result;
}
