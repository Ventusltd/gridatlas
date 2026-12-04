# T02 corrective engineering — offline reload isolation
Date: 4 December 2026. Authority: CC-001 and the Course of Time.
Turn 03 HOLD. Production V9.197 untouched. Candidate V9.223 (202612041613) and all immutable runtime assets preserved.

## Evidence
Inherited run 47378699536, WebKit job 145200806729: Python page.reload raises "WebKit encountered an internal error" after the plan is saved, cache entry verified and the version-scoped worker controller established. Chromium passed. This is an observed failure, not a confirmed root cause. The worker handles only GET document navigations to its own version entry, uses network-first fetch with no-store, then reads the version-specific CacheStorage key or returns 503. No runtime change is justified until a controlled comparison distinguishes the browser emulation path from genuine origin unavailability.

## Corrective experiment
The existing composed browser regression now supports an additional real-origin-outage mode. It starts the same read-only Node preview server on the dedicated CI loopback origin, confirms HTTP 200, shuts down the process before each offline reload and proves TCP connection refusal without route interception. It restarts the origin at the identical URL to exercise online recovery. The same version-scoped worker, stored plan, viewer, pin controls, no-GPS contract, replacement, explicit restore, generation isolation, forgetting, offline 503 and storage-denial assertions remain mandatory. Saved viewer now also requires HTTP 200. Browser-emulation mode retains context.set_offline and the original reload, with no retry, alternate navigation, suppression or skip. Both modes log controller, scope, active state, cache presence and navigation response/failure details. The real-origin mode runs early after browser installation in the existing two-engine matrix; the original emulation remains required later. No workflows added.

## Decision matrix
- Both modes pass: exact-head evidence supports the existing regression, but historical cause may remain intermittent; repeat failing engine as needed.
- Real origin passes, WebKit emulation fails: browser-emulation-specific failure is supported, not proven to be a WebKit engine defect; reduce to a minimal fixture before changing the gate.
- Real origin fails: investigate actual worker navigation/fetch/cache response and fix in a new immutable successor; do not accept T02.
- No successful observed completion: gate stays red/pending. Do not advance T03.

No local browser binaries are available in this execution environment; the new CI run is the authoritative executable verification. No physical device testing, deployment, or merge. Signed: ChatGPT GPT-6.2, T02 corrective engineering.
