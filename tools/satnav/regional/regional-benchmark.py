#!/usr/bin/env python3
"""ORIENT-17.2: public fixture measurements, not an independent access oracle."""
import json, math, pathlib, sys, time, urllib.request
from collections import defaultdict
URL, ROOT = sys.argv[1], pathlib.Path(sys.argv[2])
# Public city landmarks; no owner coordinates. First call per pair is not process-cold.
FIXTURES = {
    "central": ((51.5074,-0.1278),(51.513,-0.117)),
    "southbank": ((51.5033,-0.1196),(51.5055,-0.0754)),
    "west": ((51.5154,-0.1755),(51.5044,-0.2187)),
    "north": ((51.5320,-0.1240),(51.5413,-0.1464)),
}
def dist(a,b):
    p,q=map(math.radians,(a[0],b[0]))
    h=math.sin((q-p)/2)**2+math.cos(p)*math.cos(q)*math.sin(math.radians(b[1]-a[1])/2)**2
    return 6371008.8*2*math.asin(min(1,math.sqrt(h)))
rows=[]
for name,(a,b) in FIXTURES.items():
    for mode in ("pedestrian","auto"):
        for objective,options in (("recommended",{}),("distance",{"shortest":True,"disable_hierarchy_pruning":True})):
            for attempt in range(6):
                body=json.dumps({"locations":[{"lat":p[0],"lon":p[1]} for p in (a,b)],"costing":mode,"costing_options":{mode:options},"units":"kilometers"}).encode()
                start=time.perf_counter()
                row={"fixture":name,"mode":mode,"objective_requested":objective,"attempt":attempt,"request_bytes":len(body),"straight_m":dist(a,b)}
                try:
                    with urllib.request.urlopen(urllib.request.Request(URL+"/route",data=body,headers={"Content-Type":"application/json"}),timeout=25) as res:
                        data=res.read(8_000_001)
                    if len(data)>8_000_000: raise ValueError("oversize")
                    trip=json.loads(data)["trip"]
                    length=trip["summary"]["length"]*1000
                    assert trip["status"]==0 and length>0 and trip["legs"] and all(x.get("shape") for x in trip["legs"])
                    row.update(ok=True,response_bytes=len(data),distance_m=length,estimated_s=trip["summary"]["time"],maneuvers=sum(len(x.get("maneuvers",[])) for x in trip["legs"]))
                except Exception as exc:
                    row.update(ok=False,error=type(exc).__name__)
                row["latency_ms"]=round((time.perf_counter()-start)*1000,3)
                rows.append(row)
                # Persist incrementally, including failures.
                (ROOT/"benchmark-rows.json").write_text(json.dumps(rows,indent=2))
groups=defaultdict(list)
for row in rows: groups[(row["mode"],row["objective_requested"],"first-pair" if row["attempt"]==0 else "repeat")].append(row)
summary=[]
for key,rs in groups.items():
    ok=[x for x in rs if x["ok"]]
    times=sorted(x["latency_ms"] for x in ok)
    summary.append(dict(mode=key[0],objective=key[1],temperature=key[2],attempts=len(rs),success=len(ok),failure=len(rs)-len(ok),p50_ms=times[(len(times)-1)//2] if times else None,p95_ms=times[math.ceil(.95*len(times))-1] if times else None))
(ROOT/"benchmark-summary.json").write_text(json.dumps({"groups":summary,"process_cold":"not measured","optimality":"not proven","access_oracle":"not performed","rows":len(rows)},indent=2))
print(json.dumps(summary))
if any(not x["ok"] for x in rows): sys.exit(9)
