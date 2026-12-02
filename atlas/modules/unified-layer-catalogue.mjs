// Metadata only: no DOM, network or map ownership. Agent 2 supplies native registry and external selectedIds.
// Shift decimal digits exactly, avoiding binary rounding in V-to-kV conversion.
function canonicalVoltage(quantity, unit) {
  const [whole, fraction = ''] = quantity.split('.');
  const digits = whole + fraction;
  const point = whole.length - (unit === 'v' ? 3 : 0);
  const padded = point <= 0 ? '0.' + '0'.repeat(-point) + digits
    : point >= digits.length ? digits + '0'.repeat(point - digits.length)
    : digits.slice(0, point) + '.' + digits.slice(point);
  const [integer, decimal = ''] = padded.split('.');
  const tail = decimal.replace(/0+$/, '');
  return (integer.replace(/^0+(?=\d)/, '') || '0') + (tail ? '.' + tail : '') + 'kv';
}
export function normalizeLayerText(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/(?<!\d)\.(?!\d)|(?<=\d)\.(?!\d)/g, ' ')
    .replace(/(\d+(?:\.\d+)?|\.\d+)\s*(?:[-‐‑‒–—]\s*)?(kv|v)\b/g, (_, n, unit) => canonicalVoltage(n, unit))
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/[^\p{L}\p{N}.]+/gu, ' ').trim().replace(/\s+/g, ' ');
}

export function createLayerCatalogue(initial = []) {
  const records = new Map();
  let sorted = [];
  const cmp = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  function register(entries) {
    if (!Array.isArray(entries)) throw new TypeError('Expected metadata array');
    const batch = new Map();
    for (const raw of entries) {
      if (!raw || typeof raw.id !== 'string' || !raw.id.trim() || typeof raw.label !== 'string' || !raw.label.trim()) throw new TypeError('Stable id and label required');
      const id = raw.id.trim();
      if (batch.has(id)) throw new Error(`Duplicate layer id: ${id}`);
      const aliases = raw.aliases ?? [];
      if (!Array.isArray(aliases) || aliases.some(a => typeof a !== 'string')) throw new TypeError('Aliases must be strings');
      const record = {id, label:raw.label.trim(), aliases:Object.freeze([...aliases])};
      for (const key of ['category','technology','voltage','region','operator','availability']) {
        if (raw[key] != null) {
          if (typeof raw[key] !== 'string') throw new TypeError(`${key} must be text`);
          record[key] = raw[key];
        }
      }
      Object.freeze(record);
      const name = normalizeLayerText(record.label), machine = normalizeLayerText(id);
      const terms = [name,machine,...aliases.map(normalizeLayerText),...['category','technology','voltage','region','operator','availability'].map(k => normalizeLayerText(record[k]))].filter(Boolean);
      const tokens = [...new Set(terms.join(' ').split(' '))];
      batch.set(id,{record,name,machine,terms,tokens});
    }
    for (const [id,entry] of batch) records.set(id,entry);
    sorted = [...records.values()].sort((a,b)=>cmp(a.name,b.name)||cmp(a.record.id,b.record.id));
    return records.size;
  }
  function remove(id) {
    if (!records.delete(id)) return false;
    sorted = sorted.filter(x=>x.record.id!==id);
    return true;
  }
  function search(query = '', {page=1,pageSize=100,selectedOnly=false,selectedIds=new Set()} = {}) {
    if (!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100) throw new RangeError('page >= 1 and pageSize 1..100 required');
    if (!Number.isSafeInteger((page-1)*pageSize)) throw new RangeError('Page offset too large');
    if (!selectedIds || typeof selectedIds.has !== 'function') throw new TypeError('Read-only selectedIds.has required');
    const q = normalizeLayerText(query), parts = q.split(' ').filter(Boolean);
    // Complete voltage tokens are constraints, not fuzzy text.
    const voltages = parts.filter(p => /^\d+(?:\.\d+)?kv$/.test(p));
    const buckets = [[],[],[],[],[]];
    for (const entry of sorted) {
      if (selectedOnly && !selectedIds.has(entry.record.id)) continue;
      if (!voltages.every(v => entry.tokens.includes(v))) continue;
      let rank = 4;
      if (q) {
        if (entry.machine===q || entry.name===q) rank=0;
        else if (entry.name.startsWith(q)||entry.machine.startsWith(q)) rank=1;
        else if (entry.terms.some(t=>t===q)) rank=2;
        else if (parts.every(p=>entry.tokens.some(t=>t.startsWith(p)))) rank=3;
        else if (!parts.every(p=>entry.tokens.some(t=>t.includes(p)))) continue;
      }
      buckets[rank].push(entry.record);
    }
    const total = buckets.reduce((n,b)=>n+b.length,0);
    let skip = (page-1)*pageSize;
    const rows = [];
    for (const bucket of buckets) {
      if (skip>=bucket.length) {skip-=bucket.length;continue;}
      rows.push(...bucket.slice(skip,skip+pageSize-rows.length));
      skip=0;
      if (rows.length===pageSize) break;
    }
    return {total,page,pageSize,rows};
  }
  register(initial);
  return Object.freeze({register,remove,search,get size(){return records.size;}});
}
