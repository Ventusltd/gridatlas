# KUIPER V9.222 integration record (development only)

Generation `202612041435`, composition `v9.222`, parent V9.221 `202612041230` (9fc6e01; test-only PRs #158 and #159 merged at 578fafd). Production stays V9.197 (`atlas/current.json` blob `7b4174dfeafaa7cd80df215e070a77deee7a1e1a`). Not accepted, not promoted. Browser emulation is not iPhone acceptance.

## TD-1: GPS timestamp admission

The R02 watch callback now keeps three decisions separate:

1. Ordering (`gps/kuiper-v9221-fix-order.mjs`). A reading is considered only if it is newer than the last committed reading. Only accepted readings commit, so a rejected reading never moves the watermark.
2. Admission (the canonical `assessFieldState` and `fixQuality`). A reading becomes the displayed fix only if it is usable or poor.
3. Freshness (the same canonical `fixQuality`, 10 000 ms). The displayed fix is re-checked by the 500 ms refresh and by `getFix()`.

V9.221 merged decisions 2 and 3: any reading that failed admission called `setFix(null)`. One future-stamped or timestamp-less reading therefore erased a valid fix. V9.222 adds `gps/kuiper-v9222-admission.mjs`. Its `holdsFix()` leaves the displayed fix untouched only when the reading's sole defect is its timestamp (stale or non-finite with valid coordinates and accuracy) and the displayed fix is itself still usable or poor. The held fix keeps its own timestamp, so it expires exactly as before: preserving it cannot extend its lifetime. No timestamp tolerance was added.

These cases still fail closed, unchanged: invalid coordinates or accuracy, permission denial, background, readings from before resume, and readings that arrive when no fix is currently valid.

Evidence: `gps/kuiper-v9222-admission.test.mjs` runs the exact callback bodies. V9.221 reproduces 3 TD-1 defects; V9.222 passes the 14 inherited cases plus 13 timestamp, clock-correction and suspension cases. ChatGPT's `kuiper-gps-disappearance-browser.py` independently reproduces TD-1 on V9.221 (`ORIENT_EXPECT_TD1=1`) and passes on V9.222.

## Return-to-start: one authoritative setting

Before V9.222 the setting lived in three places. The camera's `closed` flag drove guidance, the Field survey button reflected the survey perimeter, and the walk read the button's `aria-pressed`. An accepted `setClosedLoop(true)` reached neither the walk nor the button. A `setClosedLoop(true)` refused at the pin limit still left the walk adding a return leg.

In V9.222:

- The camera (`202612041435-kuiper-r02-camera.js`) owns the setting. It exposes `isClosedLoop()` and emits `satnav:loop` on every change. Edits keep the setting while the plan can still return to FROM (FROM set, 3 or more pins, under the pin limit) and clear it otherwise.
- The walk (`202612041435-kuiper-r03-walk.js`) reads `isClosedLoop()` and re-plans on `satnav:loop`. It no longer reads the button.
- The Field survey (`202612041435-satnav-field-survey.js`) mirrors `satnav:loop`. It closes or reopens the perimeter to match, and turns the loop off with the existing message if the pins cannot form a perimeter.

Remaining by design: when `setClosedLoop(true)` is refused (no FROM, or at the pin limit), the survey still draws the perimeter and says "Perimeter drawn. Return guidance unavailable." The return leg stays off in both the camera and the walk.

Evidence: `kuiper-v9222-loop-browser.py` covers the direct API, the user control, waypoint editing (a completed waypoint stays completed; the final leg targets the original FROM), route replacement (no return leg silently reintroduced), saved-plan restore through the real Save and Use saved plan buttons, and the loop disabled. Run against V9.221 with `KUIPER_EXPECT_DEFECT=1`, the defect is observed: the walk stays at "Waypoint 1 of 2" after an accepted `setClosedLoop(true)`. The inherited arrival suite's return-journey step is generation-aware: on V9.222 it asserts that the walk follows the API instead of clicking the control a second time.

## UKPN retries (ChatGPT, PR #160, 03d671b)

`20261204-kuiper-ukpn-retry-native-viewport.js` replaces `g203-regional-native-viewport.js` for `substation-intelligence`. It is byte-identical outside the viewport retry block (asserted by the proof). Retries back off at 1, 2, 4, 8 and 16 s with a 30 s cap, use monotonic deadlines and keep one request in flight. `kuiper-ukpn-retry.test.mjs` reports 80 assertions, 60 baseline attempts against 5 for the candidate in 30 s, and recovery at 31 s. `kuiper-ukpn-retry-browser.py` wraps the PR #158 layer-failure suite with a budget of 5 extra requests per 30 s.

## The earlier "null fix after map rotation" (run 47333651449)

This was a harness artefact, not an application state transition. `page.evaluate("()=>map.jumpTo({...})")` returns the MapLibre Map, because `jumpTo` returns `this`. Playwright then serialises that object graph. Measured locally in Chromium, the evaluate took 12.3 s from the harness's side, with page timer gaps up to 1.5 s. The next assertion therefore ran more than 10 s after the last GPS fix, and the fix had correctly expired. In that run the arrow script had just evaluated `getMap().jumpTo({bearing:120})` this way when it logged `fix: null`. Both remaining callers (`kuiper-v9221-arrow-browser.py` and `kuiper-gps-disappearance-browser.py`) now return nothing from the evaluate.

## Composition

- 19 cartridges; four successors.
  - Camera, walk and field survey: exact substitutions over their predecessors, asserted in `tools/proofs/202612041435-v9222.proof.mjs`.
  - UKPN: identical outside its bounded retry block.
- One dependency pin appended (62 in total).
- `index.html` and the shell are unchanged.
- Every V9.221 cartridge file is still present with its recorded SHA-256.
- Freshness limits are unchanged: compass 3000 ms, GPS 10 000 ms.
