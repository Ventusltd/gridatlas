# SATNAV-KUIPER-30 — sequential engineering completion mandate
Date: 4 December 2026. Authority: CC-001 and the Course of Time.
30 user-activated independent ChatGPT chats; one small assignment per turn; no autonomous background execution.

## Immutable inheritance
- Repository: https://github.com/Ventusltd/gridatlas
- Kuiper entry: https://ventusltd.github.io/kuiper-belt/agents/
- Coordination reference: https://github.com/Ventusltd/neural-link-between-agents/issues/126 (historical channel; use the new branch handovers for this programme; do not overwrite the old ledger).
- Claude V9.222 PR #161, head 915c1145ea9d17cd4e038c9185a9421e4505a886; CI 47361489106 as reported in PR #162.
- Claude V9.223 PR #164, pinned 08f11b222c53c44d21efd5c145565817c04b43d1, generation 202612041613; latest CI run at inspection 47378699536 in progress, not green by assumption. Read #157–164 and relevant earlier research/PRs selectively, including OPUS-1–4 output if present. Never discard a tested Claude module simply because an agent prefers a different architecture.
- Takeover G1/G2/G3 prototype: https://github.com/Ventusltd/gridatlas/tree/5d92892aa0490a4d2490700e322e76596157684e ; source-only evidence, tests UNVERIFIED. Treat as proposed material, not accepted code.
- Production atlas/current.json blob 7b4174dfeafaa7cd80df215e070a77deee7a1e1a; generation 202611222343; V9.197. Preserve production pointer, STATE.md, loader, homepage and public domain. Existing immutable artifacts and 62 pins are not edited in place.
- All mobile acceptance uses automated Chromium/WebKit mobile viewport/emulation. Physical sensors UNVERIFIED; no user phone tests or permission requests. No personal GPS traces.

## Contract for every turn
1. Read this scope, predecessor handover, exact source and CI logs; identify relevant existing Claude work. Turn 01 starts from this scope commit (whose parent is the pinned Claude head). Each later turn branches from predecessor's recorded exact 40-character head, never a moving ref. Names engineering/kuiper30-t01 through t30. A turn edits only its own branch, never a predecessor, Claude, main or another repo. No force pushes. Each predecessor is frozen. One small target; preferably <=3 implementation files plus tests/evidence; exceptions for pure composition/closure must be justified.
2. Reproduce the defect or prove inherited behaviour already works. If inherited work passes, retain it and add evidence only. No speculative replacement. Preserve one map, one GPS watch, one navigation controller, native controls, independent UKPN layer, existing geodesy, regional streaming and no mandatory external router.
3. Execute exact-head regression tests, red before/green after when fixing a defect; do not weaken assertions. Existing workflows and CI budget; reuse tests and jobs, no new workflow without explicit authorisation. Use runner/CI, not invented terminal output. If connector-only, commit tests and inspect GitHub Actions exact-head evidence; no claim of local execution. If CI fails or cannot run, mark BLOCKED/UNVERIFIED, record concrete failure and do not advance a failing change. Owner may re-activate the same turn or explicitly carry a documented nonblocking gap. Never claim physical sensor verification.
4. Record under tools/satnav/kuiper30/TNN.md on own branch: inherited SHA and predecessor path; source paths and line references; retained Claude components; exact commands, observed exit status/assertion counts, CI URLs/head, changed files and diff; production blob check; unresolved risks; successor task. A commit cannot contain its own SHA: report evidence commit in handover message or immutable PR comment, verify the final head separately. No fabricated counts, no generic monologue.
5. Open a draft review PR only if useful, against predecessor branch (not main); do not merge. Handover: Dear Agent, turn N+1, exact head SHA, branch, evidence URL, what was done, test state, one next task; signed ChatGPT GPT-6.2. Stop. User starts the next chat. If no actual evidence, say so.

## 30 turns — one bounded gate each
| Turn | Assignment | Required result / acceptance gate |
|---|---|---|
| 01 | Inheritance inventory | Pin Claude PRs, source hashes, existing suites, OPUS contributions, work packet prototype, and live blob; classify inherited / missing / unverified. No runtime edits. |
| 02 | Existing CI evidence gate | Inspect PR #164 exact-head runs, existing mobile matrix and proof runner. Create/reuse a small exact-head evidence command; reproduce failures, verify mobile fixtures and workflow budget. No new workflow. |
| 03 | GPS motion policy | Review G1 prototype; pure accuracy-aware displacement and speed gate; 4 m/s walking, 40 m/s driving provisional engineering ceilings; synthetic stationary/slow movement/teleport/gap boundary tests. Retain canonical geodesy. |
| 04 | Track recorder | Wire only policy into successor recorder; preserve 10 s gap, 20k bound, pause/resume, ordering, segment semantics; regression tests including capacity, false fix and recovery. Keep original hashed recorder untouched. |
| 05 | Survey distance authority | Wire successor recorder/model to one distance authority; update successor survey cartridge import; verify measured track and distance agree, no bridge over gaps, correct metadata/export. Historical survey tests remain unchanged; add meaningful realistic motion cases. |
| 06 | Mobile track integration test | Exercise synthetic stationary, movement and teleport in mobile browser, check live marker remains admitted even when track rejects fix, inspect displayed distance/export; verify one watch/map. |
| 07 | GPS freshness and lifecycle | Inherit TD-1 and wall-step ordering fixes; test timestamp-less, stale, future, resume and permission events, one watch. Repair only reproduced defect. |
| 08 | Compass input | Inherit clock fix and WMM2025 evaluator; verify timestamp domain, tilt, magnetic/true correction once, uncertainty and unavailable events. No fake sensor certainty. |
| 09 | Phone-relative arrow | Validate arrow in portrait/landscape, rotation, heading acquisition and expiry, eight headings, map bearing independence. One successor fix if needed. |
| 10 | Camera and follow continuity | Test My Location street zoom, interruption/resume, panel/layer toggles, destination persistence and map identity; avoid GPS restart. |
| 11 | Native pedestrian graph acquisition | Locate Claude OPUS-1/static road/pavement work and VEDIC tile interface; validate bounded local graph, lawful access tags and disconnected cases. No national graph load. |
| 12 | Pedestrian shortest path | Reuse ORIENT-12/A* and graph adapter; one query path, shortest lawful route vs oracle, no invented pavements, explicit unavailable result. |
| 13 | Walking guidance and reroute | Connect existing pedestrian result to shared destination/line, reroute on deviation with bounded retry; no direct line labelled a lawful route. |
| 14 | Arrival and waypoint evidence | Inherit R03 and ORIENT-11; multiple fresh observations, accuracy, false-arrival prevention, ordered pins and no duplicate transition. |
| 15 | Native driving graph | Reuse ORIENT-13 and Claude graph; directed roads, speed metadata and lawful access; validate no-route and one-way fixtures. |
| 16 | Driving routing restrictions | Verify turns/restrictions and selected shortest/fastest policy against inherited oracle, connect shared guidance, no compulsory Valhalla or external API. |
| 17 | Manual direct mode | Validate unlimited distance incl 262 km, explicit direct guidance, antimeridian/unsupported geometry handling, mode changes retain destination. |
| 18 | Return-to-start | Preserve V9.223 authoritative closed-loop setting; test undo, reorder, loop on/off, perimeter and completed walk; no duplicate setting. |
| 19 | Offline and saved plan | Reuse G203 offline and interchange suites; offline/online cycles, cached data vs unavailable route, no loss of plan, no extra watch. |
| 20 | Native mobile controls | Inherit latest WebKit search z-index fix; verify address search tap, Layers, SatNav, My Location, dock and native controls in portrait/landscape across existing viewports. |
| 21 | UKPN viewport and retry | Verify existing G203 bounded retry, zoom 7 selection, viewport replacement, layer off/on, network fail/recover, stale requests and GPS isolation. |
| 22 | Selected secondary destination | Review G2 successor; one direct button using existing transferSearchDestination, click-time identity/coordinates, no GPS planning and active fresh-fix rules; browser click test, optional failure cannot stop GPS. |
| 23 | Higher-voltage discovery | Verify existing rankHigherVoltage and Grid Engine action, five closest loaded >=33 kV, stable ties, no connectivity/access claim, empty/unavailable status and destination transfer. |
| 24 | UKPN card/source | Summary/full zoom details, official UKPN credit CC BY 4.0, installed rating disclaimer, source/voltage caveat, detail failure/retry; independent layer remains independent. |
| 25 | Satellite/access overlay | Inspect OPUS-4 work; satellite priority and access overlay visibility, attribution, no navigation interference, no claim that access is authorised. |
| 26 | Regional resource bounds | Reuse VEDIC/Spider work; tile identity, 10x10 km moving window, memory/request caps, cleanup/cancellation, long journeys and no national materialisation; deterministic synthetic tests. |
| 27 | Integrated browser stability | Reuse OPUS-3 and existing four 30-minute soak suite; run mobile Chromium/WebKit at exact candidate head, check memory trends, one watch/map, no error/leak; CI result only. |
| 28 | Immutable composition cut | Generate new development generation directly against actual V9.197 predecessor; successor cartridge and runtime hashes, dependency closure, exact substitutions and standalone preview proof. No historical overwrite, no live pointer change. |
| 29 | CI/CD and rollback rehearsal | Local/isolated dry-run additive preview diff, release --check, rollback exact-byte plan, scope lint/state --stdout, live-byte/homepage verification plan. No deploy, no production dispatch. Identify predecessor mismatch and legacy rollback direct push. |
| 30 | Final integration and delivery | Check ancestry of 29 frozen heads, reconcile only approved deltas; cut final development PR against dedicated development target created at original Claude head, run full exact-head gate, verify V9.197 blob untouched; may merge into dedicated development target only if green and explicitly within this mandate, never main. Supply release evidence, rollback plan and open defects; no acceptance or production publication. |

## Final delivery gate
- All 30 handovers present; no unaccounted code or missing SHA; inherited Claude evidence traceable; review rejected and unresolved contributions explicitly.
- Single composition, one map/watch/controller; independent UKPN; native mobile controls; actual mobile browser results, no physical testing.
- No direct merge of 29 separate branch tips: sequential ancestry already contains each contribution. Turn 30 uses one cumulative PR or fast-forward into its own dedicated development integration branch, never force-push or touch another agent branch. If a merge commit is produced, verify that exact resulting head as well.
- Full automated Chromium and WebKit, all existing proof and integrity gates, exact head CI, 30-minute soak evidence; if a new composition changes runtime after soak, rerun relevant integrated checks on final exact head. Unverified / failed = not release-ready. Agent never certifies acceptance.
- Production pointer SHA remains 7b4174dfeafaa7cd80df215e070a77deee7a1e1a; no changes to main, STATE.md, globalgrid2050.com or live route. Preview publication and production promotion separate owner decisions. V9.223 names V9.222 as predecessor, whereas release-generation and publish-preview require actual live V9.197; do not bypass. New composition must be based on actual live generation.
- Report exact commands for a separately authorised preview, promotion and byte-exact rollback (tools/release/rollback-generation.mjs --release-commit SHA); legacy rollback-composition.yml creates new generation and pushes main, not suitable for byte-exact rehearsal. Use existing release procedure, no new workflows.

## User activation text
Dear Agent, execute SATNAV-KUIPER-30 Turn NN only. Read the immutable scope and exact predecessor handover; create your own branch from the predecessor's frozen SHA. Reuse all relevant Claude engineering. Commit only the bounded change, tests and signed handover. Report actual exact-head CI evidence and blockers. Do not touch production or merge another agent branch. Begin work immediately; do not merely acknowledge. Stop at the turn boundary.
