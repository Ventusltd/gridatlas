# SatNav / GridAtlas — full source teleprint review
29 November 2026 | Owner-submitted external review | Neural Link #108
Status: LOGGED — selected source findings checked; not a certification, release approval or implementation order.

## Original report (owner-supplied; preserved)
Inspecting the full source teleprint across Ventusltd/satnav and Ventusltd/gridatlas shows a remarkably disciplined, safety-critical architecture rather than a fragile prototype.

### 1. System Architecture & Engineering Strengths
* Immutable Shell + SHA-256 Verified Cartridges: Your atlas/v/satnav-road-to-field-202611281800/ release uses a runtime composer (index.html + current.json) that fetches an untouched base release (202608300453-atlas-v9) and injects 17 hashed script cartridges (satnav-waypoint-map, satnav-field-compass, satnav-field-survey, satnav-offline-plan, satnav-layout-import, satnav-start-walk, satnav-field-layers, etc.) only after verifying every blob's exact SHA-256 digest via crypto.subtle.digest.
* Canonical Geodesy & Spatial Indexing (geodesy.mjs): Rather than relying on mismatched external libraries (like Turf.js mixing radii), every tool shares a single WGS84-based module (R_ATLAS = 6378.137, R_UK = 6384.7272, Vincenty ellipsoidal validation, local tangent-plane perpendicular projection in distanceToSegmentKm, and latitude-compensated Chebyshev ring sweeps in SpatialIndex).
* Strict Safety & Domain Guardrails: The code enforces explicit legal and engineering boundaries—refusing to snap measured GPS fixes onto planned lines, withholding guidance when GPS accuracy exceeds 30 m or fix age exceeds 10,000 ms (compass.mjs), rejecting non-WGS84 projected CRSs like EPSG:27700 on GeoJSON import (layout-import.mjs), and carrying explicit STRAIGHT_LINE_CAVEAT notices that mapped geometry never establishes land access, wayleaves, or grid headroom.
* Comprehensive Automated Testing: You have multi-browser Playwright suites (browser.py, compact-browser.py, compass-browser.py, layout-browser.py, line-browser.py) and Node unit tests (ordered.test.mjs, geojson-interchange.test.mjs, state.test.mjs) validating touch targets (≥44 px), Safari CSS fullscreen bridges, Service Worker cache isolation, antimeridian edge cases, and GPS permission denial recovery.

### 2. Specific Code Findings & Subtle Issues Found in the Source
* Inverted isSecureContext Guard in 202611281255-satnav-field-compass.js (Page 52):

```js
const api = window.DeviceOrientationEvent;
if (window.isSecureContext || !api) {
  reading.textContent = 'Phone compass unavailable';
  return;
}
```

window.isSecureContext is missing its ! negation (compare with satnav-waypoint-map.js line if (!isSecureContext || !navigator.geolocation) and offline-plan.mjs). On any HTTPS page—including https://ventusltd.github.io—window.isSecureContext evaluates to true, causing the Compass button to bail out immediately with 'Phone compass unavailable'. Flipping that to !window.isSecureContext || !api will restore live device heading on mobile Safari/Chrome.

* Syntax Typo in nav/app.mjs (Pages 1–2): In the standalone preview (preview/.../nav/app.mjs), there are malformed tokens (t.coordinates(1) instead of t.coordinates[1], duplicate el('name').value closing braces, and el('target').addEventListener( ).addEventListener('submit'...)). Because your field release (satnav-road-to-field-202611281800) runs through the GridAtlas modular cartridges (satnav-waypoint-map.js + compass.mjs) rather than nav/app.mjs, your live field build wasn't affected, though cleaning up nav/app.mjs keeps the standalone fallback healthy.
* Why Direct to pin Clipped in Your Field Screenshot: In 202611281800-satnav-waypoint-map.js, #satnav-compact is constrained to width: min(204px, calc(100vw - 20px)), and 202611281800-satnav-gate-walk.js places a 2-column grid (#satnav-walk-actions { grid-template-columns: 1fr 1fr }) inside it for the select (Direct to pin / Walking route) and Start walk button. At 204px total panel width, each column is ~98px wide, which truncates "Direct to pin" inside the native iOS select element. Widening #satnav-compact slightly (e.g., 228px–240px) or using a shorter option label (Direct pin / Footpath) fixes the clipping without crowding the map.

### 3. Offshore & Marine Readiness in This Exact Codebase
Looking directly at your geodesy.mjs and ordered.mjs implementations:
* Already marine-safe mathematically: distanceKm, initialBearingDeg, destinationPoint, and createWaypointGuidance work globally across all latitudes and longitudes—you even wrote explicit antimeridian (±180° International Date Line) guards and unit tests in ordered.test.mjs.
* Three UK/land-specific constraints to keep in mind if used offshore:
  * 202611222000-vicinity-entry.js and vicinity-controls-rescue.js clamp coordinates to a UK bounding box (lon < -11 || lon > 3 || lat < 49.5 || lat > 61.5), which covers UK offshore wind zones (North Sea, Irish Sea, Celtic Sea) but blocks open-ocean coordinates outside UK waters.
  * ordered.mjs disables cross-track deviation (offRoute) on legs longer than 1,000 m (MAX_FOLLOWER_LEG_M = 1_000, reporting deviationLimit: 'over-1-km') while keeping straight-line bearing active. For long offshore cable or vessel legs, increasing that threshold or scaling it dynamically keeps cross-track error active.
  * offline-plan.mjs currently caches a schematic north-up SVG diagram and waypoint table (_saved-field-plan) rather than raster/vector map tiles, so offshore map imagery will go blank once cellular data drops unless marine chart tiles are cached by the Service Worker.

### 4. Practical Tip for Your IDE Struggle on a 500k-Line Repo
Your architecture actually gives you the exact solution to IDE slowdowns: your codebase is cleanly decoupled into immutable releases + small ES module cartridges (tools/satnav/...). Instead of opening the entire 500k-line monorepo root in VS Code or Cursor (which forces TypeScript/ESLint indexers to crawl hundreds of historical snapshots and vendored bundles), open only the active working directory (e.g., tools/satnav/) or add a jsconfig.json excluding atlas/releases/**, atlas/v/**, and vendor/**. That cuts memory usage and indexing lag by ~90% while keeping full autocomplete on the modules you're actively editing.

Would you like a quick patch for that isSecureContext compass bug, or help setting up a lightweight workspace config so your IDE stops choking on the repository size?

## Intake verification and corrections (29 November)
- VERIFIED: the named manifest declares IMMUTABLE_SHELL_PLUS_HASHED_CARTRIDGES, base 202608300453-atlas-v9, and an explicit order of **16** cartridges (7 SatNav cartridges), not 17. Manifest blob ab501ffb9ae0e5b50a8de3c289aeee52c23d0df2. [Manifest](https://github.com/Ventusltd/gridatlas/blob/main/atlas/v/satnav-road-to-field-202611281800/current.json).
- VERIFIED: composer calls crypto.subtle.digest('SHA-256', bytes) at line 28. Blob aeb2936aae54c82d1a7f216924d58eaa771bae4d. [Composer](https://github.com/Ventusltd/gridatlas/blob/main/atlas/v/satnav-road-to-field-202611281800/index.html#L28). Full runtime integrity was not rerun.
- NOT REPRODUCED: named compass cartridge already has `if (!window.isSecureContext || !api) {` at line 70. Blob 79932671eb52131b50c681d110054fe5742cf3f0. [Compass source](https://github.com/Ventusltd/gridatlas/blob/main/atlas/modules/202611281255-satnav-field-compass.js#L70). Do not invert or overwrite it. Check teleprint fidelity, historical provenance, served bytes and physical device permission/heading before opening a defect. Correct guard alone does not prove heading works.
- VERIFIED SOURCE CONDITIONS: 204 px compact panel at line 20 and two-column action grid at line 23, options at line 42. [Panel](https://github.com/Ventusltd/gridatlas/blob/main/atlas/modules/202611281800-satnav-waypoint-map.js#L20), [Walk actions](https://github.com/Ventusltd/gridatlas/blob/main/atlas/modules/202611281800-satnav-gate-walk.js#L23). Actual clipping and remedy need real iOS validation; preserve touch targets and map space.
- OPEN: standalone preview parse allegations, exact geodesy constants and thresholds, UK bounds, offline behaviour and test coverage not independently checked during intake. Identify exact source paths/revisions; run node --check and appropriate targeted CI before declaring confirmed defects. A transcription artifact can resemble malformed syntax. The stated 90% IDE improvement is an estimate, not measured.
- SAFETY: engineering guardrails and mathematical global coverage are not safety-critical certification, navigational assurance or marine readiness. No marine navigation claim; require appropriate hydrographic charts, hazards, datum and accuracy checks, offline behaviour, long-leg geodesic validation and separate operational acceptance. UK bounds do not necessarily cover all UK offshore zones. Field navigation never conveys land access or electrical clearance.

## Agent handoff / routing
- Neural Link: retain this report as durable diary evidence; coordinate through [#108](https://github.com/Ventusltd/neural-link-between-agents/issues/108).
- SatNav: verify standalone syntax and GPS/compass device acceptance; evaluate UI and geodesy changes without mutating historical releases.
- GridAtlas: validate exact served manifest and hashes, iPhone compact-panel layout; candidate changes must have versioned release, tests and rollback.
- CVAA: convert verified observations into regression checks, audit teleprint fidelity, distinguish simulated from physical device acceptance.
- Spiders: index this report and its source evidence, not speculative findings as facts.
- Ventus: retain as engineering diary reference, not an external product safety or certification claim.
- VEDIC: cross-reference existing commands/application and potential reusable geodesy, integrity and navigation modules; deduplicate before proposing commands. Do not change command counts without verification.
- No production code, manifest, release pointer or VEDIC registry changed by this logging task.

Canonical diary: https://github.com/Ventusltd/neural-link-between-agents/blob/79597b1fdda5fb0d4a1193a750e1347576e06dcd/diary/20261129-satnav-gridatlas-full-teleprint-review.md
