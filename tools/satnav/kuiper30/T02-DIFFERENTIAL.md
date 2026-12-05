# T02 corrective differential — 4 December 2026

## Initial differential

Prior exact head: 9da0c518ebb1080e526f12864f8deec2a07e9c47
Run: https://github.com/Ventusltd/gridatlas/actions/runs/47391079700
WebKit job: https://github.com/Ventusltd/gridatlas/actions/runs/47391079700/job/145244480301

Observed: Chromium full suite passed; WebKit real-origin outage returned 200 for saved plan, 503 for no plan and recovered online. WebKit mobile matrix, arrow and six arrival scenarios passed on candidate 202612041613. Original emulated-offline reload again failed despite activated worker and cached HTTP 200. The original full gate remains red. This is not yet a proven browser defect.

Added an independent, local HTTP fixture with a minimal cache-only worker and byte-identical current production-candidate worker, each crossed with actual server shutdown and context offline emulation, fresh context/origin per case. Explicit marker body and HTTP 200 required. Real outage controls and all Chromium cases must pass. Only the already-observed WebKit reload signature is collected as a diagnostic outcome; the original full application regression remains mandatory and unchanged. No runtime, production, workflow-count or Playwright version change.

Decision matrix: minimal cache-only reproduces signature => failure independent of GridAtlas/its worker logic; actual-worker-only failure => investigate network-first worker; neither fails => investigate composed application or suite context. No final root-cause claim until evidence. No T03 start. New CI evidence pending.

## Confirmed root cause and correction

The original V9.223 test reproduced on Playwright Python 1.63.0 with WebKit 26.6 r2359 on Windows 11. The worker was active, its scope matched the candidate route, and CacheStorage held HTTP 200. After `context.set_offline(True)`, `page.reload()` failed at line 129 with `WebKit encountered an internal error`. Ubuntu 24.04 on exact head `225da608b63d6d5b779fe95d9cb1cf077a1e687e` reproduced the same failure for a cache-only worker and the candidate worker in headed and headless WebKit on 1.62.0 and 1.63.0. Both real-origin controls passed in those jobs. [Original workflow failure](https://github.com/Ventusltd/gridatlas/actions/runs/47394999299/job/145258096976) · [Exact-head 1.62.0 differential](https://github.com/Ventusltd/gridatlas/actions/runs/47420479750/job/145347376174) · [Exact-head 1.63.0 differential](https://github.com/Ventusltd/gridatlas/actions/runs/47420479750/job/145347376546)

At exact head `225da608`, the full Ubuntu Chromium job passed. The full Ubuntu WebKit job passed the real-origin control and the preceding regressions, then exited 1 at the same simulated saved-plan reload. The strict WebKit jobs on that head failed the emulated cases on both old pins. [Exact-head Chromium](https://github.com/Ventusltd/gridatlas/actions/runs/47420479750/job/145347376472) · [Exact-head WebKit](https://github.com/Ventusltd/gridatlas/actions/runs/47420479750/job/145347376499)

1. Playwright forwards offline emulation through `Network.setEmulateOfflineState`. In the affected WebKit build, the `m_emulateOfflineState` guard in the WebProcess's `WebLoaderStrategy::scheduleLoad` schedules an internal load failure before sending `ScheduleResourceLoad` to the NetworkProcess. That bypasses the usual `startWithServiceWorker` dispatch, so the navigation never reaches the worker or its cached response. Ubuntu and Windows browser stderr both identify `WebLoaderStrategy::internallyFailedLoadTimerFired()` at line 704. [Playwright WebKit driver](https://github.com/microsoft/playwright/blob/v1.63.0/packages/playwright-core/src/server/webkit/wkPage.ts#L757-L759) · [WebProcess emulation guard](https://github.com/microsoft/playwright/blob/v1.63.0/browser_patches/webkit/patches/bootstrap.diff#L18235-L18247) · [NetworkProcess worker dispatch](https://github.com/WebKit/WebKit/blob/4d05d732e5a84f32675bef4cc135a2e7a9269a87/Source/WebKit/NetworkProcess/NetworkConnectionToWebProcess.cpp#L592-L642)
2. A real origin shutdown leaves that emulation guard unset. The NetworkProcess dispatches to the worker, whose network-first fetch fails and falls back to the candidate's scoped cache or its HTTP 503 no-plan response. Reopening the origin allows online recovery. A cache-only worker and the upstream literal-response fixture isolate the failure from GridAtlas's fetch strategy and cache implementation. [Upstream issue #42775](https://github.com/microsoft/playwright/issues/42775)
3. Playwright 1.64.0 includes WebKit r2370 and the upstream page-target initialization fix that forwards the configured offline state. The r2370 Windows binary contains the `NetworkConnectionToWebProcess_SetEmulateOfflineState` IPC name, which was absent in r2359. Browser stderr places the intentionally blocked outbound fetch in `NetworkProcess/NetworkLoad.cpp(254)` while the navigation succeeds. An independent local HTTP trace confirmed HTTP 200 from the service worker, a cached body marker, `navigator.onLine == false`, zero origin navigation requests while emulated offline, and one origin navigation request after restoring online mode. Both visual modes produced the same result. [WebKit r2370 roll](https://github.com/microsoft/playwright/pull/43084) · [Playwright initialization fix and regression tests](https://github.com/microsoft/playwright/pull/42894/files)

The existing `orient17a-browser` workflow pins Playwright 1.64.0 for the Turn 02 WebKit lane. The strict independent WebKit job checks 1.64.0 and 1.65.2, each with a distinct WebKit build and the same eight cases. The Chromium lane uses its existing 1.63.0 pin. The original composed test, differential fixture, candidate and worker are byte-identical to the baseline.

| Windows Playwright / WebKit | Headed | Headless | Original V9.223 simulated test |
| --- | --- | --- | --- |
| 1.63.0 / 26.6 r2359 | 2 real passes, 2 emulation failures | 2 real passes, 2 emulation failures | Failed at saved-plan reload, exit 1 |
| 1.64.0 / 27.2 r2370 | 4 passes | 4 passes | Passed all assertions, exit 0 |
| 1.65.2 / 27.2 r2388 | 4 passes | 4 passes | Passed all assertions, exit 0 |

The unmodified original simulated Chromium test also passed on 1.63.0 / Chromium r1243. The passing composed emulation runs returned HTTP 200 with the saved plan and HTTP 503 after forgetting it, then completed the injected storage-denial check. The Windows outage comparison used a local four-second loopback timeout to observe an actual TCP refusal through Winsock. CI retains its existing one-second timeout.

To reproduce the original comparison, open the Turn 02 checkout and start the candidate server with `node tools/satnav/serve.mjs 8873`. In a second terminal, use isolated Playwright Python environments for 1.63.0 and 1.64.0 with the matching WebKit binaries installed via `python -m playwright install webkit` (`--with-deps` on Ubuntu). Run the following from the checkout, once per environment.

```bash
DEBUG=pw:browser G203_CANDIDATE_ROUTE=/atlas/v/202612041613/ LINE_TEST_BROWSERS=webkit \
  python -u tools/satnav/g203-swarm-05-offline-browser.py
```

For the headed/headless comparison on Linux, use the same fixture and the `xvfb-run` command from the strict workflow job. The upstream source path, exact-head Ubuntu baseline, matched browser builds and runtime traces isolated the defect without a separate custom WebKitGTK build.

## Complete local regression

All applicable `orient17a-browser` checks passed on Windows 11 build 26200 with Node 24.15.0 and Python 3.13.18. The V9.223 composed browser step exited 0 in Chromium 1.63.0 and WebKit 1.64.0, including the inherited defect reproductions, navigation, four viewport checks, and original simulated offline test. The separate real-origin regression also exited 0 in both engines and independently observed two TCP refusals per engine. It returned HTTP 200 with a saved plan and HTTP 503 after forgetting it. The strict fixture passed all eight cases per corrected WebKit version. All three saved-plan unit tests passed.

The initial local WebKit run encountered a Windows path separator mismatch in an inherited static proof and an early browser closure in the separate real-origin run. Both passed on isolated reruns. The Windows harness normalized path separators for that proof and used the extended Winsock refusal timeout for the outage controls. The repository proof and test sources retain their original assertions, and the CI workflow still runs on Ubuntu 24.04.

Scope lint passed and regenerated state matched `STATE.md` byte for byte. The production composition on `main` identified V9.197 with blob `7b4174dfeafaa7cd80df215e070a77deee7a1e1a`. The local diff contains the workflow pin and this evidence. Acceptance remains pending exact-head Ubuntu CI for the local corrective commit.
