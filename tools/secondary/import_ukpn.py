"""Compile the pinned UKPN source into the existing GridAtlas Parquet contract.

Source rows are preserved; map points are grouped by exact secondary site FLOC.
Requires duckdb. Run in a working directory, not an immutable shell.
"""
import argparse
import hashlib
import json
import math
import zipfile
from collections import defaultdict
from pathlib import Path

SHA = 'c75933d86f4872a5f54712c0a945c283bb9038323a2ae9567df51ba3ce1b75c5'
SOURCE = 'grid_ukpn_secondary'
def read_source(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA:
        raise ValueError('source archive hash mismatch')
    with zipfile.ZipFile(path) as z:
        raw = json.loads(z.read('ukpn-secondary-site-transformers.geojson'))
    assert raw['type'] == 'FeatureCollection' and len(raw['features']) == 74719
    return raw['features']

def compile_sites(rows):
    sites = defaultdict(list)
    ids = set()
    for f in rows:
        p = f['properties']
        site, tx = p['secondarysitefunctionallocation'], p['transformerfunctionallocation']
        assert site and tx and p['dno'] in ('EPN','SPN','LPN')
        ids.add(tx)
        sites[site].append(f)
    assert len(sites) == 56309 and len(ids) == 74712
    mapped = []
    points = 0
    for site, group in sorted(sites.items()):
        coords = set()
        dnos = {f['properties']['dno'] for f in group}
        assert len(dnos) == 1
        for f in group:
            g = f['geometry']
            if g is None:
                continue
            c = g['coordinates']
            assert g['type'] == 'Point' and len(c) == 2 and all(math.isfinite(x) for x in c)
            assert -11 <= c[0] <= 3 and 49.5 <= c[1] <= 61.5
            coords.add(tuple(c))
            points += 1
        assert len(coords) <= 1
        if not coords:
            continue
        voltage = sorted({f['properties']['primarywinding'] for f in group
                          if isinstance(f['properties']['primarywinding'], (int,float))
                          and f['properties']['primarywinding'] > 0})
        p = dict(name=site, type='Secondary substation (transformer register)',
                 operator='UK Power Networks ('+next(iter(dnos))+')',
                 voltage=', '.join(f'{v:g} kV primary' for v in voltage),
                 transformer_count=len({f['properties']['transformerfunctionallocation'] for f in group}),
                 source='UK Power Networks secondary site transformers',asset_class='secondary_substation')
        mapped.append(dict(type='Feature',id=site,geometry=dict(type='Point',coordinates=list(next(iter(coords)))),properties=p))
    assert len(mapped) == 54558 and points == 56685
    return mapped

def main():
    p = argparse.ArgumentParser()
    p.add_argument('archive',type=Path)
    p.add_argument('--output',type=Path,required=True)
    a = p.parse_args()
    rows = read_source(a.archive)
    mapped = compile_sites(rows)
    a.output.mkdir(parents=True,exist_ok=True)
    j=lambda x: json.dumps(x,ensure_ascii=True,separators=(',',':'))
    geo = a.output/'grid_ukpn_secondary.geojson'
    geo.write_text(j(dict(type='FeatureCollection',features=mapped))+'\n',encoding='utf-8')
    import duckdb
    db=duckdb.connect()
    db.execute("SET threads=1")
    db.execute("""CREATE TABLE layer AS SELECT
      unnest(?::VARCHAR[]) AS source_id, unnest(?::BIGINT[]) AS feature_index,
      unnest(?::VARCHAR[]) AS feature_id, unnest(?::VARCHAR[]) AS geometry_json,
      unnest(?::VARCHAR[]) AS properties_json""", [
        [SOURCE]*len(mapped), list(range(len(mapped))), [f['id'] for f in mapped],
        [j(f['geometry']) for f in mapped], [j(f['properties']) for f in mapped]])
    def export(query, name):
        target=a.output/name
        escaped=str(target).replace("'","''")
        db.execute(f"COPY ({query}) TO '{escaped}' (FORMAT PARQUET, COMPRESSION ZSTD)")
        return target
    out=export('SELECT * FROM layer ORDER BY feature_index','grid_ukpn_secondary.parquet')
    assert db.execute('SELECT count(*),count(distinct feature_id) FROM layer').fetchone()==(54558,54558)
    props=[f['properties'] for f in rows]
    db.execute("""CREATE TABLE transformers AS SELECT
      unnest(?::BIGINT[]) AS source_row, unnest(?::VARCHAR[]) AS feature_json,
      unnest(?::VARCHAR[]) AS site_id, unnest(?::VARCHAR[]) AS transformer_id,
      unnest(?::VARCHAR[]) AS dno, unnest(?::DOUBLE[]) AS longitude,
      unnest(?::DOUBLE[]) AS latitude""", [
        list(range(len(rows))), [j(f) for f in rows],
        [p['secondarysitefunctionallocation'] for p in props],
        [p['transformerfunctionallocation'] for p in props], [p['dno'] for p in props],
        [f['geometry']['coordinates'][0] if f['geometry'] is not None else None for f in rows],
        [f['geometry']['coordinates'][1] if f['geometry'] is not None else None for f in rows]])
    rawout=export('SELECT * FROM transformers ORDER BY source_row','ukpn_transformers.parquet')
    db.execute("""CREATE TABLE sites AS SELECT site_id, min(dno) AS dno,
       count(*) AS source_records, count(DISTINCT transformer_id) AS transformer_count,
       min(longitude) AS longitude, min(latitude) AS latitude
       FROM transformers GROUP BY site_id""")
    sitesout=export('SELECT * FROM sites ORDER BY site_id','ukpn_sites.parquet')
    counts=db.execute("""SELECT count(*), count(DISTINCT transformer_id),
       count(DISTINCT site_id), count(longitude) FROM transformers""").fetchone()
    site_counts=db.execute('SELECT count(*), count(longitude) FROM sites').fetchone()
    assert counts==(74719,74712,56309,56685)
    assert site_counts==(56309,54558)
    assert db.execute('SELECT count(*) FROM sites WHERE longitude IS NULL AND latitude IS NULL').fetchone()[0]==1751
    assert db.execute('SELECT count(*) FROM transformers t ANTI JOIN sites s USING (site_id)').fetchone()[0]==0
    manifest=dict(schema='gridatlas.ukpn-secondary.v1', source_sha256=SHA,
      source_revision='2502549fed826106c70865047a540a170dd68919',
      source_url='https://ukpowernetworks.opendatasoft.com/explore/assets/ukpn-secondary-site-transformers/',
      source_updated='2025-11-27', acquisition_date='2026-12-01',
      licence='CC BY 4.0', attribution='UK Power Networks, UK Power Networks Secondary Site Transformers, 27 November 2025',
      transformation='Source records retained in original order; exact FLOC group; no coordinate inference; deduplicate map sites, preserve null locations and raw attributes; installed ratings are not headroom.',
      duckdb_version=duckdb.__version__, source_rows=counts[0], distinct_transformers=counts[1],
      distinct_sites=counts[2], point_rows=counts[3], map_rows=site_counts[1],
      unplaced_sites=site_counts[0]-site_counts[1],
      artifacts=[dict(path=x.name,bytes=x.stat().st_size,sha256=hashlib.sha256(x.read_bytes()).hexdigest())
        for x in (geo,out,rawout,sitesout)])
    (a.output/'manifest.json').write_text(j(manifest)+'\n',encoding='utf-8')
    print(j(manifest))

if __name__=='__main__':
    main()
