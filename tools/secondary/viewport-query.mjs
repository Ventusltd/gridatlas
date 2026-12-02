// G203-05: bounded query candidate for the existing pinned map parquet.
// Not wired to native hydration: the native source/cache lifecycle must be validated first.
// Numeric-only validated predicates; no invented coordinates, LIMIT or source replacement.
export function viewportBounds(west,south,east,north,padding=0.15) {
  if (![west,south,east,north,padding].every(Number.isFinite) || south>north || south < -90 || north > 90 || padding<0 || padding>1) throw new RangeError('Invalid viewport');
  let width=east-west;
  if(width<0) width=((width%360)+360)%360;
  const latitudePad=(north-south)*padding;
  const lo=Math.max(-90,south-latitudePad), hi=Math.min(90,north+latitudePad);
  const padded=width*(1+2*padding);
  if(padded>=360) return {south:lo,north:hi,intervals:[[-180,180]]};
  const rawStart=west-width*padding;
  const start=rawStart>=-180&&rawStart<180?rawStart:(((rawStart+180)%360)+360)%360-180;
  const end=start+padded;
  // Round outward to avoid excluding boundary points through longitude wrapping.
  const outward=(a,z)=>[Math.max(-180,Math.floor((a-1e-12)*1e9)/1e9),Math.min(180,Math.ceil((z+1e-12)*1e9)/1e9)];
  return {south:lo,north:hi,intervals:end<=180?[outward(start,end)]:[outward(start,180),outward(-180,end-360)]};
}
export function viewportSQL(west,south,east,north,padding=0.15) {
  const b=viewportBounds(west,south,east,north,padding);
  const lng=b.intervals.map(([a,z])=>`(lon BETWEEN ${a} AND ${z})`).join(' OR ');
  return `WITH points AS (SELECT feature_index, feature_id, geometry_json, properties_json,
  TRY_CAST(json_extract(geometry_json,'$.coordinates[0]') AS DOUBLE) AS lon,
  TRY_CAST(json_extract(geometry_json,'$.coordinates[1]') AS DOUBLE) AS lat
  FROM read_parquet('grid_ukpn_secondary.parquet'))
SELECT feature_id, geometry_json, properties_json FROM points
WHERE lat BETWEEN ${b.south} AND ${b.north} AND (${lng})
ORDER BY feature_index`;
}
export function includesPoint(b,lon,lat) { return lat>=b.south && lat<=b.north && b.intervals.some(([a,z])=>lon>=a && lon<=z); }
