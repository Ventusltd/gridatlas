# T02 corrective differential — 4 December 2026

Prior exact head: 9da0c518ebb1080e526f12864f8deec2a07e9c47
Run: https://github.com/Ventusltd/gridatlas/actions/runs/47391079700
WebKit job: https://github.com/Ventusltd/gridatlas/actions/runs/47391079700/job/145244480301

Observed: Chromium full suite passed; WebKit real-origin outage returned 200 for saved plan, 503 for no plan and recovered online. WebKit mobile matrix, arrow and six arrival scenarios passed on candidate 202612041613. Original emulated-offline reload again failed despite activated worker and cached HTTP 200. The original full gate remains red. This is not yet a proven browser defect.

Added an independent, local HTTP fixture with a minimal cache-only worker and byte-identical current production-candidate worker, each crossed with actual server shutdown and context offline emulation, fresh context/origin per case. Explicit marker body and HTTP 200 required. Real outage controls and all Chromium cases must pass. Only the already-observed WebKit reload signature is collected as a diagnostic outcome; the original full application regression remains mandatory and unchanged. No runtime, production, workflow-count or Playwright version change.

Decision matrix: minimal cache-only reproduces signature => failure independent of GridAtlas/its worker logic; actual-worker-only failure => investigate network-first worker; neither fails => investigate composed application or suite context. No final root-cause claim until evidence. No T03 start. New CI evidence pending.
