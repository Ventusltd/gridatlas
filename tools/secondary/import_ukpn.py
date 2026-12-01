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
    db.execute('CREATE TABLE layer(source_id VARCHAR, feature_index BIGINT, feature_id VARCHAR, geometry_json VARCHAR, properties_json VARCHAR)')
    db.executemany('INSERT INTO layer VALUES (?,?,?,?,?)',[(SOURCE,i,f['id'],j(f['geometry']),j(f['properties'])) for i,f in enumerate(mapped)])
    out=a.output/'grid_ukpn_secondary.parquet'
    db.execute("COPY layer TO '"+str(out).replace("'","''")+"' (FORMAT PARQUET, COMPRESSION ZSTD)")
    assert db.execute('SELECT count(*),count(distinct feature_id) FROM layer').fetchone()==(54558,54558)
    db.execute('CREATE TABLE transformers(source_row BIGINT, feature_json VARCHAR)')
    db.executemany('INSERT INTO transformers VALUES (?,?)',[(i,j(f)) for i,f in enumerate(rows)])
    rawout=a.output/'ukpn_transformers.parquet'
    db.execute("COPY transformers TO '"+str(rawout).replace("'","''")+"' (FORMAT PARQUET, COMPRESSION ZSTD)")
    assert db.execute('SELECT count(*) FROM transformers').fetchone()[0]==74719
    print(j(dict(source_sha256=SHA,source_rows=len(rows),map_rows=len(mapped),artifacts=[dict(path=x.name,bytes=x.stat().st_size,sha256=hashlib.sha256(x.read_bytes()).hexdigest()) for x in (geo,out,rawout)])))

if __name__=='__main__':
    main()
