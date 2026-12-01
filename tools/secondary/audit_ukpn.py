"""Real-source network twin: two builds, independent SQL and legacy comparison.
Outputs are temporary, not production publication.
"""
import argparse
import hashlib
import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
import duckdb

ARCHIVE = 'https://raw.githubusercontent.com/Ventusltd/data-grid-gb/2502549fed826106c70865047a540a170dd68919/ukpn-secondary/ukpn-secondary-site-transformers.zip'
OLD = 'https://raw.githubusercontent.com/Ventusltd/data-gridatlas/8bf88da9e210ce9f61dc0398869d3369f3fa2445/202608291237-data-gridatlas/data/partitions/grid_11kv_ukpn.parquet'
def acquire(url, dest, size, sha):
    start=time.monotonic()
    with urllib.request.urlopen(url,timeout=60) as response:
        data=response.read(size+1)
    if len(data)!=size or hashlib.sha256(data).hexdigest()!=sha:
        raise ValueError('Pinned input size or hash mismatch')
    dest.write_bytes(data)
    return round(time.monotonic()-start,3)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--work',type=Path,required=True)
    work=parser.parse_args().work.resolve()
    work.mkdir(parents=True,exist_ok=True)
    archive=work/'source.zip'
    old=work/'historical.parquet'
    download_seconds=acquire(ARCHIVE,archive,2068796,'c75933d86f4872a5f54712c0a945c283bb9038323a2ae9567df51ba3ce1b75c5')
    acquire(OLD,old,1738387,'dc6af1cce4c78a211c634ceb6928d9179e2a787e1e43714b6528ac1987b79fef')
    compiler=Path(__file__).with_name('import_ukpn.py')
    builds=[]
    timings=[]
    for name in ('build-a','build-b'):
        out=work/name
        start=time.monotonic()
        subprocess.run([sys.executable,str(compiler),str(archive),'--output',str(out)],check=True)
        timings.append(round(time.monotonic()-start,3))
        builds.append(out)
    files=sorted(p.name for p in builds[0].iterdir())
    assert files==sorted(p.name for p in builds[1].iterdir())
    for name in files:
        assert (builds[0]/name).read_bytes()==(builds[1]/name).read_bytes(), name
    db=duckdb.connect()
    for table,file in [('tx',builds[0]/'ukpn_transformers.parquet'),('sites',builds[0]/'ukpn_sites.parquet'),('legacy',old)]:
        db.execute("CREATE TABLE "+table+" AS SELECT * FROM read_parquet(?)",[str(file)])
    assert db.execute('SELECT count(*),count(DISTINCT transformer_id),count(DISTINCT site_id),count(longitude) FROM tx').fetchone()==(74719,74712,56309,56685)
    assert db.execute('SELECT count(*),count(longitude) FROM sites').fetchone()==(56309,54558)
    dup=db.execute("""SELECT count(*), coalesce(sum(n-1),0),
      count(*) FILTER (WHERE sites>1),count(*) FILTER (WHERE variants>1)
      FROM (SELECT transformer_id,count(*) n,count(DISTINCT site_id) sites,
       count(DISTINCT feature_json) variants FROM tx GROUP BY transformer_id HAVING count(*)>1)""").fetchone()
    assert dup[1]==7
    old_count=db.execute('SELECT count(*) FROM legacy').fetchone()[0]
    assert old_count==15126
    db.execute("""CREATE TABLE legacy_points AS SELECT
      feature_id, json_extract_string(properties_json,'$.name') AS name,
      json_extract_string(properties_json,'$.operator') AS operator,
      json_extract_string(properties_json,'$.voltage') AS voltage,
      try_cast(json_extract(geometry_json,'$.coordinates[0]') AS DOUBLE) AS lon,
      try_cast(json_extract(geometry_json,'$.coordinates[1]') AS DOUBLE) AS lat
      FROM legacy""")
    matches=db.execute("""SELECT count(*) FROM legacy_points l WHERE EXISTS
      (SELECT 1 FROM sites s WHERE round(l.lon,6)=round(s.longitude,6)
        AND round(l.lat,6)=round(s.latitude,6))""").fetchone()[0]
    id_matches=db.execute("""SELECT count(*) FROM legacy_points l WHERE EXISTS
      (SELECT 1 FROM sites s WHERE l.feature_id=s.site_id OR l.name=s.site_id)""").fetchone()[0]
    estimates=db.execute("""SELECT count(*) FILTER (WHERE lower(coalesce(operator,'')) LIKE '%est%'),
       count(*) FILTER (WHERE lower(coalesce(voltage,'')) LIKE '%est%'),
       count(*) FILTER (WHERE feature_id IS NULL) FROM legacy_points""").fetchone()
    receipt=dict(source_download_seconds=download_seconds, compiler_seconds=timings,
      deterministic_files=files, duplicate_identifier_groups=dup[0], excess_rows=int(dup[1]),
      duplicate_groups_crossing_sites=dup[2], duplicate_groups_with_distinct_records=dup[3],
      legacy_rows=old_count, legacy_coordinate_matches_6dp=matches, legacy_exact_identity_matches=id_matches,
      legacy_estimated_operator_rows=estimates[0],legacy_estimated_voltage_rows=estimates[1],
      legacy_missing_feature_id_rows=estimates[2],
      interpretation='Coordinate coincidence is not proof of identity. Historical partition remains quarantined.')
    (work/'audit.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
    print('UKPN DATA AUDIT '+json.dumps(receipt,sort_keys=True))
if __name__=='__main__':
    main()
