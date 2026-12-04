# KUIPER-R06 — regional cache terminal ownership
4 December 2026 | CC-001 | Course of Time

Source: 65e795c606e60a9811b6a079354c15e8199f05fc
Candidate: 32f495ff10f70b194168c91e3b842252b8874f6a
Branch: engineering/kuiper-r06-vedic-cache-0401
Claim: https://github.com/Ventusltd/neural-link-between-agents/issues/126#issuecomment-7400754419
Inherited CI: https://github.com/Ventusltd/gridatlas/actions/runs/47260690993 — orientation Chromium and WebKit pass; regional and soak skipped.
Status: isolated implementation and synthetic regression tested; integration and acceptance pending.

| Exact source fragment | Engineering commentary |
| --- | --- |
| `function clear(){return setDesired([])}` | Nonterminal operation: a moving window may keep unused cache entries for future reuse. Do not use as terminal disposal. |
| `let desired=new Map(),serial=0,clock=0,disposed=false;` | Terminal lifecycle flag belongs to the cache pool, not the renderer or GPS session. |
| `if(disposed)throw Error("pool disposed");` | Reject subsequent desired-region mutation after terminal disposal rather than silently resurrecting a dead session. |
| `if(disposed)return {started,evicted};` | Admission cannot create new reservations after teardown. |
| `if(disposed)return {cancel:[],evicted:[]};` | Repeated disposal is harmless and reports no duplicate eviction/cancellation. |
| `const {cancel}=setDesired([]);` | Invalidate the desired region and mark outstanding jobs cancelled. Do not remove outstanding reservations early. |
| `const evicted=[...resident.keys()];` | Capture the identities of all residents before their ownership ledger is discarded. |
| `resident.clear();disposed=true;` | Terminal release removes resident accounting while cancellation acknowledgement remains pending. |
| `return {cancel,evicted};` | Expose ownership changes to callers that manage separate buffers or external resources. |
| `closed=true;desired.clear();pool.dispose();for(const x of active.values())x.controller.abort();` | Session shutdown orders admission closure, desired identity release, ledger disposal and transport cancellation. |
| `residents.clear();failed.clear();await idle();` | Release session references, then await outstanding jobs. An uncooperative transport can still delay closure. |
| `if(!ok\|\|x.cancelled\|\|!desired.has(x.key))return {accepted:false,reason:"failed-or-stale"};` | Inherited settle guard rejects completion after cancellation, even when bytes arrived successfully. |
| `check(q.rawOwnedBytes===q.residentBytes,"raw and ledger agree");` | The raw-byte ledger must agree with actual session-held typed arrays during steady-state ownership. This is not a measurement of JS heap, GPU or WASM. |
| `check(q.residentBytes+q.reservedBytes<=65548,"bounded budget");` | The synthetic admission budget covers retained raw bytes and conservative reservations; it is not a browser process memory cap. |
| `eq(slow.snapshot().reservedBytes,65548,"reservation remains while transport pending");` | Cancellation is a request, not proof of transport termination. |
| `complete();const done=await closing;` | Controlled late transport completion exercises cancellation without network timing assumptions. |
| `eq(await s.close(),end,"session close idempotent");` | A second close must preserve zero ownership and closed state. |

Evidence:
- Baseline reproduced: closed=true, rawOwnedBytes=0, residentBytes=1, resident=1, reservedBytes=0, inflight=0. This is inconsistent accounting, not evidence of a retained raw buffer or physical heap leak.
- Successor: 423 synthetic checks including 100 window transitions, cancellation, late results and idempotent close. Exact committed texts retrieved at immutable SHA and byte-compared to submitted strings; suite repeated with 423 passing checks.
- Execution used a V8 isolate with injected fixture URL and AbortController implementations, synthetic streaming reader and stub digest; import/export declarations were adapted for the isolate. No native Node, real network, cryptographic or browser integration test was executed in this turn.
- Source paths are additive successors; original pinned files, production pointer, workflows and shared branch not modified. No application integration or milestone advancement. No new schedules.
- Remaining: native Node execution of `node tools/vedic/regional-r06-lifecycle.test.mjs`, existing regional-stream and core tests, real digest/transport tests, integration under a new immutable candidate, Chromium/WebKit regional lifecycle and soak. Evaluate a bounded cancellation timeout that does not falsely free in-flight reservations. Review physical memory separately. Refactor duplicated unchanged functions through canonical imports if integration permits.
- Documentation quota: this partial ledger does not meet the 1,000 substantive line mandate. No padding or completion claim.

Signed: ChatGPT — GPT-6.2, KUIPER-R06.
Authority: The Course of Time.
