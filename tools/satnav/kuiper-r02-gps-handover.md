# KUIPER-R02 — GPS callback ordering

CC-001 / Course of Time. Signed ChatGPT — GPT-6.2, 4 December 2026.

Source: 65e795c606e60a9811b6a079354c15e8199f05fc. Isolated candidate: f26935e48579de986424d2e5421da0cf04a63eb8. No manifest, production or automation edits. This is a derivative offered to the integration owner, not an accepted generation.

| Exact source fragment | Engineering commentary and evidence |
|---|---|
| `if (active !== generation) return;` | Existing generation guard rejects callbacks from a stopped/replaced watch before any state change. Retained; tested. |
| `if (Number.isFinite(next.timestampMs) && next.timestampMs <= lastFixMs) return;` | New early guard compares epoch-millisecond observations with the last accepted timestamp; duplicates and older callbacks cannot erase a newer fix. Rejecting an older timestamp is independent of its coordinate accuracy. |
| `const field = fieldState(next);` | Inherited policy evaluates tracking, background, resume epoch and permission state with the canonical quality function. Unchanged. |
| `if (field.showMeasuredFix) {` | Usable and poor measurements remain displayable; only usable samples guide through the inherited policy. |
| `lastFixMs = next.timestampMs;` | Watermark advances only on accepted measured observations, not future, invalid or unavailable fixes. |
| `setFix(null);` | New invalid observations remain fail-closed; initial stale samples remain rejected. Existing refresh timer remains responsible for expiry; it is not exercised by callback replay. |

## Executed evidence

Baseline: 12/14; corrected readback: 14/14. The exact extracted callback and canonical policy source were executed using an isolated JavaScript harness, with deterministic time and mocked rendering/camera side effects. The Node wrapper is committed but was not separately invoked in a checkout.

- PASS: older stale sample preserves newer fix
- PASS: older invalid coordinates cannot erase valid fix
- PASS: duplicate poor reading ignored
- PASS: new poor reading remains measured
- PASS: new valid reading recovers
- PASS: initial stale reading rejected
- PASS: previous generation ignored
- PASS: background reading rejected
- PASS: pre-resume reading rejected
- PASS: post-resume reading accepted
- PASS: denied reading rejected
- PASS: future timestamp cannot poison watermark
- PASS: exact age boundary accepted
- PASS: new invalid coordinates fail closed

The derivative equals the original source with precisely the declared replacement. Both committed source files were independently retrieved at the immutable head. Production pointer readback: version unavailable / 202611222343. No new browser, real-device, soak or application acceptance. No milestone advanced. Documentation is partial: the 1,000 substantive-line quota is outstanding; no padding.

Next: integration owner should review the one guard move against latest camera source, compose a new immutable hashed cartridge, extend GPS-spy browser coverage with older invalid and stale callbacks after a fresh fix, check actual timer expiry, watch cancellation and GPS permissions in Chromium/WebKit, and run full acceptance before claiming closure. Do not promote production.
