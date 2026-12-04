# KUIPER-R01 — guidance boundary hardening

Authority: CC-001 / Course of Time. Signed ChatGPT — GPT-6.2.
Registered claim: https://github.com/Ventusltd/neural-link-between-agents/issues/126#issuecomment-7400764129
Inherited application: V9.217, 65e795c606e60a9811b6a079354c15e8199f05fc.
Inherited browser run: https://github.com/Ventusltd/gridatlas/actions/runs/47260690993
Isolated branch: engineering/kuiper-r01-heading-edge-audit-0401.
Code and test commit: a15b6ff4ceb9dfa9e4b06d4cd9a57f35e41c407c.
Status: implemented and locally tested additive fragment, not integrated or accepted.

## Source and verification ledger

| Exact source fragment | Engineering commentary |
| --- | --- |
| `import {relativeGuidance} from './orient17a-v9212-navigation.mjs';` | Reuses the canonical uncertainty and bearing calculation; does not fork the mathematics. |
| `export function checkedGuidance(metrics,heading,now=Date.now()){` | Maintains existing call shape; deterministic injected clock is retained for replay and testing. |
| `!Number.isFinite(now)` | Rejects NaN, infinities, strings and null before relational coercion; explicit undefined retains the existing default. |
| `!Number.isFinite(metrics?.bearingDeg)` | Missing or nonnumeric bearing cannot become a directional recommendation. |
| `metrics.bearingDeg<0` | Prevents negative geometry angles from producing invalid modulo output. |
| `metrics.bearingDeg>=360` | Canonical geometry emits a half-open [0, 360) interval; 360 is not a canonical output. |
| `!Number.isFinite(metrics?.accuracyM)` | Missing or nonfinite GPS accuracy cannot be interpreted as trusted. |
| `metrics.accuracyM<=0` | Preserves the geometry producer's positive-accuracy contract. |
| `metrics.accuracyM>30` | Preserves the existing geometry producer's maximum 30 m accuracy threshold; does not change it. |
| `!Number.isFinite(metrics?.distanceM)` | Prevents missing or NaN distance from entering angular uncertainty calculations. |
| `metrics.distanceM<=0` | Coincidence or invalid negative distance cannot yield a directional arrow. |
| `distanceM:Number.isFinite(metrics?.distanceM)&&metrics.distanceM>=0?metrics.distanceM:null` | Preserves a legitimate distance display even when direction is withheld; omits invalid negative/nonfinite measurements. |
| `relativeDeg:null` | Matches the existing SVG renderer's fail-closed finite-angle check. |
| `label:"Direction uncertain"` | Retains established user-facing terminology and stable-label behaviour when direction is absent. |
| `reason:metrics?.reason??"Invalid geometry or clock"` | Preserves specific canonical geometry diagnoses when available. |
| `return relativeGuidance(metrics,heading,now);` | Valid geometry is delegated unchanged; heading freshness, uncertainty, reference and disturbed checks remain canonical. |
| `const now=1796356860000;` | Fixed epoch fixture, not a simulated live sensor clock. |
| `const m={bearingDeg:0,accuracyM:3,distanceM:100};` | Synthetic northbound target with a positive uncertainty radius. |
| `const head={reference:'true',degrees:0,accuracyDeg:3,timestampMs:now};` | Valid true-north heading fixture; no physical sensor claim. |
| `['stale at +3001ms',m,head,now+3001,false]` | Exact upper freshness rejection retained. |
| `['exact +3000ms',m,head,now+3000,true]` | Exact inclusive boundary retained. |
| `['future observation',m,head,now-1,false]` | Future heading must not be accepted. |
| `['NaN clock',m,head,NaN,false]` | Reproduced baseline failure: a finite direction was emitted when relational comparisons were both false. |
| `['negative infinite clock',m,head,-Infinity,false]` | Regression: existing rejection remains. |
| `['positive infinite clock',m,head,Infinity,false]` | Regression: existing rejection remains. |
| `['string clock',m,head,String(now),false]` | Reproduced baseline acceptance by JS coercion; candidate rejects. |
| `['null clock',m,{...head,timestampMs:0},null,false]` | Reproduced baseline coercion to epoch zero; candidate rejects. |
| `['negative accuracy',{...m,accuracyM:-1},head,now,false]` | Reproduced baseline understated uncertainty; candidate rejects. |
| `['zero accuracy',{...m,accuracyM:0},head,now,false]` | Reproduced baseline acceptance of unknown/unphysical accuracy; candidate rejects. |
| `['accuracy above 30m',{...m,accuracyM:31},head,now,false]` | Reproduced baseline acceptance inconsistent with the geometry producer; candidate rejects. |
| `['negative bearing',{...m,bearingDeg:-1000},head,now,false]` | Reproduced baseline malformed angle; candidate rejects. |
| `['bearing 360',{...m,bearingDeg:360},head,now,false]` | Reproduced baseline noncanonical input acceptance; candidate rejects. |
| `['negative distance',{...m,distanceM:-2,accuracyM:-3},head,now,false]` | Rejects invalid combined geometry, even when distance is greater than the negative accuracy. |
| `['NaN distance',{...m,distanceM:NaN},head,now,false]` | Retains rejection of nonfinite distance. |
| `['inside uncertainty',{...m,distanceM:2},head,now,false]` | Keeps the existing within-accuracy suppression. |
| `['magnetic heading',m,{...head,reference:'magnetic'},now,false]` | No substitution of uncorrected magnetic headings. |
| `['disturbed heading',m,{...head,disturbed:true},now,false]` | Existing disturbance check preserved. |
| `['west',{...m,bearingDeg:270},head,now,true]` | Valid westbound result remains unchanged. |
| `assert.equal(Number.isFinite(result.relativeDeg),expected);` | Tests the direction-present contract used by the application renderer. |
| `if(expected)assert.deepEqual(result,relativeGuidance(metrics,heading,clock));` | Tests complete result equality for valid cases rather than just angle existence. |
| `assert.equal(result.relativeDeg,null);` | Tests the sentinel consumed by the renderer. |
| `assert.equal(result.label,'Direction uncertain');` | Tests the explicit uncertainty label for every rejected fixture. |

## Executed evidence

- Exact function source compared with immutable GitHub source before the baseline/candidate comparison: 12/20 baseline, 20/20 candidate.
- Independently reconstructed all three files locally and checked Git blob hashes against GitHub readback: inherited navigation 0a897653a7f96c45d732886f0b48093aedb05b67; candidate 8145ba48af33540927356f1512d15dbbf433182c; test e79019c777ff3d3e15586679965454ef175dcbca.
- Ran `node --test kuiper-r01-checked-guidance.test.mjs`: 20 passed, zero failed, zero skipped.
- This is a defensive API boundary defect, not proof that the current application's canonical geometry and Date.now() path exposes it during normal use.
- No new cross-browser run, soak, field test, numbered composition, milestone acceptance or production promotion. No scheduled activation added.
- The 1,000-line documentation target remains outstanding; this ledger documents the actual fragment without fabricated padding.

## Next action

Integration coordinator: review whether to fold these guards into a new numbered navigation module rather than retain a wrapper. Keep V9.217 immutable, update only the new candidate's pinned dependencies and run R01 unit tests plus composed Chromium/WebKit, regional and soak acceptance. Separately examine createReference's clock input contract; no fix for that function is claimed here. Do not change freshness or accuracy thresholds.

Signed: ChatGPT — GPT-6.2. Authority: The Course of Time.
