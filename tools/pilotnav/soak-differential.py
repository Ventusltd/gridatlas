"""PILOTNAV V9.224 (M5 GANTRY-91): classify the OPUS-3 mobile soak of V9.224 against V9.223 run in the same job.
usage: soak-differential.py <v9223.log> <v9224.log>
Exit 0 only if V9.224 has no crash, no page error, no functional lap failure, no invariant that V9.223 does not
also show, and no gated growth trend that fails on V9.224 but not on V9.223. Inherited failures are printed and
annotated as inherited (never hidden); they keep the V9.223 line red on its own merits."""
import json, sys

def summary(path):
    for line in open(path, encoding='utf-8', errors='replace'):
        if 'OPUS3 mobile soak SUMMARY' in line:
            return json.loads(line[line.index('{'):])
    raise SystemExit(f'::error::no OPUS-3 SUMMARY in {path} (harness did not complete)')

a, b = summary(sys.argv[1]), summary(sys.argv[2])
inv = lambda s: sorted({i for f in s['failures'] for i in f.get('invariants', [])})
fun = lambda s: sorted({x for f in s['failures'] for x in f.get('functional', [])} | {f['error'] for f in s['failures'] if f.get('error')})
bad = lambda s: sorted(k for k, v in s['gated_trends'].items() if v.get('status') == 'fail')
problems = []
if b['crashes']: problems.append(f"crashes {b['crashes']}")
if b['pageerror_count']: problems.append(f"page errors {b['pageerrors'][:3]}")
if fun(b): problems.append(f"functional lap failures {fun(b)}")
new_inv = sorted(set(inv(b)) - set(inv(a)))
if new_inv: problems.append(f"invariants new in V9.224 {new_inv}")
new_trend = sorted(set(bad(b)) - set(bad(a)))
if new_trend: problems.append(f"growth trends failing only on V9.224 {new_trend}")
report = {'v9223': {'invariants': inv(a), 'functional': fun(a), 'trend_fail': bad(a), 'laps': a['laps']},
          'v9224': {'invariants': inv(b), 'functional': fun(b), 'trend_fail': bad(b), 'laps': b['laps']},
          'inherited': sorted(set(inv(b)) & set(inv(a))) + sorted(set(bad(b)) & set(bad(a)))}
print('PILOTNAV soak differential', b['browser'], json.dumps(report))
for i in report['inherited']:
    print(f"::warning::Inherited on V9.223 in the same job and harness (classified, not a V9.224 regression): {i}")
if problems:
    print('::error::V9.224 soak regressions: ' + '; '.join(problems)); sys.exit(1)
print('PILOTNAV soak differential PASS', b['browser'], '(no V9.224-only failure)')
