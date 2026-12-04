# SATNAV-KUIPER-20: V9.221 time contract and R01 integration

Development candidate V9.221, generation `202612041230`, parent V9.220 `53f2904` (generation `202612041046`).
Production remains V9.197. This is not accepted. All evidence comes from simulated sensors in the Chromium and WebKit engines. None of it comes from a physical iPhone.

## 1. Time domains

| Domain | Source | Steps? | Used for (V9.221) |
| --- | --- | --- | --- |
| Browser monotonic | `performance.now()`, `Event.timeStamp` (`DOMHighResTimeStamp`) | Never steps. May pause while the device sleeps. | Compass sample order and freshness (3000 ms). Detecting wall-clock steps. |
| Unix epoch (wall) | `Date.now()` | Steps on a manual change or an NTP step. Slews slowly. | The "now" instant for all GPS gates, the WMM date and lifecycle watermarks. |
| Device orientation timestamp | `Event.timeStamp` | Monotonic in current engines. Epoch (>1e12) in legacy engines. | Normalised to monotonic by `orient17a-v9221-event-clock.mjs`. |
| Geolocation timestamp | `GeolocationPosition.timestamp` (EpochTimeStamp) | Follows the wall clock. | GPS order (`kuiper-v9221-fix-order.mjs`) and the 10 s freshness check against `Date.now()`. |
| Navigation lifecycle | `resumeAfter`, `notBefore`, `lastTimestamp`, `lastSample` (= `Date.now()` at suspend, route start or edit) | Wall domain. | Rejecting pre-suspension or out-of-order fixes. Rebased after a backward step. |
| Route creation and suspension | `setTargets(now)`, `setRoute(now)`, `suspend(now)` | Wall domain. | As above. |

Rule: every comparison has both sides in one domain. Where a function compares a sample with `now`, the sample's age is measured in its own domain, and only the comparison instant is taken from the other domain within the same call. No tolerance window bridges the two clocks. The only constant added is `WALL_STEP_MS = 1000`. It sets how large a sudden backward jump in the measured offset `Date.now() − performance.now()` must be before it counts as a discontinuity. It does not widen any freshness gate.

## 2. Defects corrected

| # | Defect | Where (V9.220) | Reproduction | Correction | Regression |
| --- | --- | --- | --- | --- | --- |
| T1 | Fresh compass samples dropped as "future" because two clocks were compared directly | `orient17a-v9214-event-clock.mjs` (fixed in V9.219) | `orient17a-v9219-event-clock.test.mjs`; CI drop counter: 69/2000 before, 0 after | Age measured within the event's own clock (V9.219) | as before |
| T2 | After a backward wall step, every compass sample is rejected (`t <= last`) until the wall clock catches up, so the arrow is dead | `orient17a-v9219-event-clock.mjs` (`stamp` converts to wall at stamp time) | `orient17a-v9221-time-contract.test.mjs` §A2; browser `KUIPER_EXPECT_DEFECT=1` against V9.220 | Clock output kept monotonic; the compass computes `age = performance.now() − sample` and passes `now − age` to WMM and the gates | §A, browser scenario 6 |
| T3 | After a backward wall step, the GPS watermark `timestamp <= lastFixMs` rejects every fix, freezing GPS | `20261204-kuiper-r02-camera.js` callback | §F, and the V9.220 guard asserted to reject | `kuiper-v9221-fix-order.mjs`: the watermark clears only when the offset falls by more than 1 s **and** the fix is fresh in the current wall domain | §B, `kuiper-v9221-r02-callback.test.mjs` (14 R02 cases) |
| T4 | Direct walk `notBefore`/`lastTimestamp` and ordered guidance `notBefore`/`lastSample` freeze after a backward step, so the target becomes null and the arrow is hidden | `kuiper-r03-direct.mjs`, `orient17a-v9212-ordered.mjs` | `kuiper-v9221-wallstep.test.mjs` (R03 freeze reproduced) | `kuiper-v9221-wall-domain.mjs` returns the negative step, and the watermarks are shifted by it. Arrival evidence is reset. Pre-suspension fixes stay rejected. | same test: single target, suspension and multi-waypoint progress preserved |
| T5 | The walk cartridge's `resumeAfter` freezes guidance after a backward step that follows any earlier backgrounding | `202612041046-kuiper-r03-walk.js` | browser scenario 9 then 6 | `rebaseResume()` at the start of `render()` | browser |
| R1 | `relativeGuidance` accepted a NaN/string/null clock, accuracy ≤ 0 or > 30 m, bearing outside [0, 360), and negative distances | `orient17a-v9212-navigation.mjs` | R01 fixtures: baseline 12/20 | Guards folded into the canonical function in `orient17a-v9221-navigation.mjs` (no wrapper controller) | §C, 20/20 |
| R2 | `createReference.resolve` with a NaN clock made every freshness comparison false | `orient17a-v9212-heading.mjs` | §C | `orient17a-v9221-heading.mjs` rejects a non-finite or non-numeric clock | §C |

### R01 review: superseded or integrated

| R01 boundary | Status in V9.221 | Reason |
| --- | --- | --- |
| Finite numeric `now` | Integrated in `relativeGuidance` and `createReference` | Not reachable through the app's `Date.now()` today, but it is the module contract. |
| Bearing in [0, 360), accuracy in (0, 30], distance > 0 | Integrated | `geometry()` already guarantees these on the app path. The guard protects every other caller. |
| Heading freshness, future and reference checks | Already canonical (unchanged) | |
| Event-time validation | Superseded by the V9.219/V9.221 event clock | The clock rejects non-finite, negative, future and stale stamps before any heading exists. |
| Wrapper `checkedGuidance` | Not used | One canonical function. There is no second compass controller and no extra listener. |

## 3. Sensor-to-arrow path (V9.221)

| Code (file) | Purpose |
| --- | --- |
| `window.addEventListener('deviceorientation'/'deviceorientationabsolute', handler)` (compass cartridge) | One handler, added on permission and removed in `stop()`. The browser test counts exactly one of each after three toggles. |
| `eventClock.stamp(event)` (`orient17a-v9221-event-clock.mjs`) | Monotonic time. Rejects repeated, out-of-order, future (own domain), stale (> 3000 ms) and pre-reset samples. |
| `eligibleObservation(event, frame, t)` (`v9212-heading`) | WebKit magnetic heading with accuracy in (0, 25] and the device not flat or inverted. Anything else resets the heading. |
| `filter.push(obs)` (`orient17a-heading-filter.mjs`) | Smoothing with τ = 300 ms. A jump of 60° or more must persist for 250 ms, and then carries the jump as accuracy inflation, so a 180° reversal shows no confident arrow for about 0.6–1 s. |
| `age = eventClock.now() − raw.timestampMs; fresh = 0 ≤ age ≤ 3000` (compass `render`) | Freshness in the monotonic domain. |
| `geometry(fix, target, now)` (`v9212-navigation`) | GPS in the epoch domain: age ≤ 10 000 ms, accuracy in (0, 30] m, and distance > accuracy before any bearing exists. |
| `reference.resolve({...raw, timestampMs: now − age}, fix, now)` (`v9221-heading` → WMM2025) | Magnetic to true north with sigma-based accuracy. Fails closed outside the model domain. |
| `relativeGuidance(metrics, trueHeading, now)` (`v9221-navigation`) | `r = ((bearing − heading + 540) mod 360) − 180`, in [−180, 180). Withheld if the combined uncertainty `asin(acc/d) + headingAcc` exceeds 45°. |
| `arrow.style.transform = rotate(r deg)` | Device-relative only. Map bearing is never added. The browser test rotates the map by 120° and requires the angle to change by less than 2°. |
| `distance.textContent` | Shown whenever `geometry` yields a distance, including when the heading is unavailable (browser scenario 5). |

## 4. Remaining assumptions

- `GeolocationPosition.timestamp` follows the system wall clock. A fix delivered with a timestamp ahead of `Date.now()` is rejected, as before.
- A backward step smaller than 1 s is treated as drift. Watermarks are not rebased, so recovery takes at most that drift.
- After backgrounding, the compass needs a user tap to restart. This follows the iOS permission lifecycle and is shown in the UI as "Compass suspended".
- `assessFieldState`'s `resumedAt` and the camera's `locationRequestedAt` are epoch watermarks. After a backward step they only delay camera recentring and the resume notice. They do not affect guidance.
- WebKit emulation is not iPhone acceptance. Physical field checks are still outstanding (see the milestone evidence matrix).
