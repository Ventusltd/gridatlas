# KUIPER G1–G3 takeover — 4 December 2026
Base: 08f11b222c53c44d21efd5c145565817c04b43d1; original b47d7b75713c8e4d622d13b7fbb2800c9cf7756d. Intervening commit changes responsive panel, composition and proofs only. Production blob 7b4174dfeafaa7cd80df215e070a77deee7a1e1a. No promotion or acceptance.

## G1
recorder.mjs:15–23 accepts every usable point; survey/model.mjs:69–85 counts every accepted displacement. compass.mjs:2–9 checks age and accuracy, not motion. Camera :490–515 live GPS unchanged. Successor recorder and survey model use separate anchor and previous plausible observation; sum of accuracy radii is an uncertainty envelope, not a statistical guarantee. Speed lower bound rejects implausible displacement, 4 m/s walking and 40 m/s driving. Survey is explicitly walking; driving option available for other consumers. Stationary samples update observation time but not track/distance. Isolated jumps do not become anchors. Gaps >10 s create new segment, no bridging. Persistent erroneous fixes may re-anchor after a gap; actual sensors UNVERIFIED.
Commands: node --test tools/satnav/track/recorder-motion.test.mjs; KUIPER_BASELINE=1 node --test tools/satnav/track/recorder-motion.test.mjs (expected failure). Existing tests untouched.

## G2
| Capability | Existing source | Gap / change |
|---|---|---|
| Selected secondary destination | camera:543–566, 623–638, 708–725 | Only higher voltage destination shown; direct button delegates to transferSearchDestination, including existing no-GPS planning and active GPS quality gates |
| Higher voltage | camera:571–608; convergence-unlimited.mjs:56–68 | nearest five from loaded inventory only, not electrical topology |
| Card details | regional-card.js:24–62 | summary zoom 7+, full 16+, detail failure displayed; no explicit retry button |
| Offline | native viewport:1294–1331; regional-data-viewport.js:32–36 | HTTP cache not offline guarantee; bounded retry; GPS independent |
| Licence | regional-card.js:57–62 | CC BY 4.0 source and interpretation shown; persistent layer-level credit desirable |
Command: node --test tools/satnav/guidance/selected-secondary.test.mjs; KUIPER_BASELINE=1 node --test tools/satnav/guidance/selected-secondary.test.mjs (expected failure in camera wiring). Node verifies helper and source wiring, not actual DOM click; mobile CI required.

## G3 — dry-run only
Main current generation 202611222343 (V9.197); V9.223 current.json previous_generation 202612041435 (V9.222). publish-preview.mjs:114–117 requires previous_generation equal base live; release-generation.mjs:139–148 does too. Direct supported publication/promotion of 202612041613 cannot pass against V9.197. Do not bypass or rewrite frozen manifests. PR #162 remains open and additive, and does not move production. Prepare new generation cut directly against 202611222343 with full closure, then docs/RELEASE.md:39–45: node tools/release/publish-preview.mjs --generation NEW --allow PATH (enumerate supporting additions; no --push for rehearsal); inspect diff and gate; owner approves via documented acceptance mechanism; node tools/release/release-generation.mjs --generation NEW --check; node tools/release/release-accepted.mjs --generation NEW --rehearsal (local only). After explicit approval only owner merges release. Verify node tools/release/check-live.mjs --generation NEW --wait and live-bytes job. Check node tools/scope/loop.mjs lint; node tools/scope/loop.mjs state --stdout | diff -u STATE.md - (loop:285–303).
Exact rollback after release: node tools/release/rollback-generation.mjs --release-commit RELEASE_SHA --reason "Restore V9.197"; verify git rev-parse HEAD:atlas/current.json equals protected blob; state matches parent; owner reviews/merges rollback PR, live-bytes and homepage verification. Legacy rollback-composition.yml:74–82 validates confirmation string and generation but :148–168 creates a NEW generation and pushes directly to main; cannot restore byte-exact original pointer. No expected live SHA input or explicit owner identity/environment approval. Do not dispatch it for this objective. No release or rollback executed.

## Integration boundary
Additive successor files only; candidate manifest/cartridge pins deliberately unchanged. Integration requires new generation and full automated mobile Chromium/WebKit evidence. Test execution UNVERIFIED at commit time. No location logs.

## Evidence correction — 4 December 2026
The previously recorded local Node exit codes and pass counts were not supported by a completed execution in this session and are withdrawn. Node version, local reconstruction and network status are likewise UNVERIFIED. No claim of red/green execution is made. Actual connector-based source checks: the original camera did not contain the direct secondary button or its canonical transfer call; the successor does (false/false → true/true). Successor survey import and single distance authority were also checked as source text. All Node tests, real DOM click, full repository suite, mobile browser matrix, physical sensors and release rehearsal are UNVERIFIED until a runner produces exact-head evidence. The optional selected-secondary helper is imported only on click inside try/catch, to isolate it from GPS startup.

## Exact call-site changes (successor files)
```diff
--- atlas/modules/202612041613-satnav-field-survey.js
+++ atlas/modules/kuiper-g1-field-survey.js
@@ -12,2 +12,2 @@
-      const { createFieldSurvey } = await import(new URL('tools/satnav/survey/model.mjs', root));
+      const { createFieldSurvey } = await import(new URL('tools/satnav/survey/model-motion.mjs', root));
       const survey = createFieldSurvey({ fixQuality: api.fixQuality, distanceKm: api.distanceKm });
--- atlas/modules/202612041613-kuiper-r02-camera.js
+++ atlas/modules/kuiper-g2-r02-camera.js
@@ -571,1 +571,11 @@
-    actions.append(button('Ventus Grid Engine', async () => {
+    actions.append(button('Use selected substation as destination', async () => {
+      try {
+        const { transferSelectedSecondary } = await import(new URL('tools/satnav/guidance/selected-secondary.mjs', root));
+        if (!current()) return;
+        const result = transferSelectedSecondary({current,selectedOrigin,site,
+          transfer: handle => panel.satnavSurvey.transferSearchDestination(handle)});
+        if (!result.ok) output.textContent = result.reason;
+      } catch {
+        if (current()) output.textContent = 'Selected asset destination unavailable; try again';
+      }
+    }), button('Ventus Grid Engine', async () => {
```
See added files for complete test contents and implementation. Existing historical files are not replaced.
