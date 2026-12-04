# KUIPER-R07 — native dock lifecycle
CC-001 / Course of Time, 4 December 2026. Source: 65e795c606e60a9811b6a079354c15e8199f05fc (V9.217). New cartridge is NOT selected by any release manifest. No production or schedule change.

| Exact code fragment | Engineering commentary |
|---|---|
| `let suspended=false;` | Lifecycle state is local to this single dock instance; initially the document is active. It does not own GPS, map or layer state. |
| `const ready=()=>{` | Centralise mounting and observation decisions so readiness, resume and fullscreen notifications cannot take inconsistent paths. |
| `if(suspended)return;` | Disallow mount attempts during the simulated suspended state; queued readiness events must not restart the observer before resume. |
| `if(mount())observer.disconnect();` | Once all three controls are found and moved, stop subtree observation to avoid steady-state DOM mutation overhead. |
| `else observer.observe(D.documentElement,{childList:true,subtree:true});` | If any control is missing, rearm observation of asynchronous DOM insertion; no periodic polling, no new timer. |
| `const observer=new MutationObserver(ready);` | A single observer is reused over repeated page lifecycles; no additional observer instance per resume. |
| `ready();` | Initial mount uses exactly the same logic as resume; it is called only after observer initialisation. |
| `D.addEventListener('satnav:ready',ready);` | Preserve the existing SatNav readiness signal and allow it to retry only while active. |
| `for(const event of ['fullscreenchange','webkitfullscreenchange'])D.addEventListener(event,ready);` | Both fullscreen event names route through the shared mount contract. Actual OS fullscreen permission is outside the fixture. |
| `W.addEventListener('pageshow',()=>{suspended=false;ready()});` | Resume clears the suspension guard and rearms late-control observation if the mount fails. The original used mount directly, which left the observer disconnected. |
| `W.addEventListener('pagehide',()=>{suspended=true;observer.disconnect()});` | Every hide disconnects observation, replacing the previous once-only handler; repeated suspend/resume must not leak active observation. |
| `const host=D.fullscreenElement||D.webkitFullscreenElement||D.body;` | Unchanged host choice; use the real document fullscreen element when present, otherwise body. |
| `if(!host||!toggle||!tray||!layers)return false;` | Mount is atomic with respect to required node availability; the new ready path interprets failure as a request to observe. |
| `for(const el of [toggle,tray,layers])if(el.parentElement!==dock)dock.append(el);` | Preserve node identity and installed listeners through reparenting, rather than cloning controls. |
| `expect(dock).to_have_count(1)` | Browser regression rejects both missing dock and duplicated dock. |
| `originals.every(n=>n.parentElement===d && document.getElementById(n.id)===n)` | Test asserts original elements, not merely identical replacement HTML. |
| `document.querySelector('#selection').checked` | A fixture checkbox remains selected across remounts; this does not prove actual layer state on a composed map. |
| `assert rect and rect['width']>=44 and rect['height']>=44, (selector,rect)` | Independent 44 CSS-pixel touch target contract tested on a 320×568 fixture. |
| `node.click()` | Playwright performs actual browser hit-tested interactions; fixture listeners record dispatch. |
| `assert page.evaluate('window.clicks')==[3,3,3]` | Three reparenting checkpoints each deliver one click to each original listener. |
| `assert page.locator('#g203-native-dock-style').count()==1` | Confirms no duplicate style element during normal fixture lifecycle. |
| `assert page.evaluate('window.clicks')==[1,1,1]` | Deferred fixture must mount and deliver each interaction after two simulated hide/show cycles. |

## Verification
- Original cartridge SHA-256: 235ac784de8c94dd1538cbc2f8a66a286b75d0a11a2c9ceff23d470832e2fddd; copied local source matched immutable manifest hash and 4807-byte length.
- Corrected local cartridge SHA-256: 50f5ed48f1aa4fa0f5950d59cc32581538f5bd05b2779d92b738976c626be97b.
- System Chromium / Playwright: original normal PASS, deferred FAIL (dock count zero); corrected normal PASS, deferred PASS.
- Local WebKit executable unavailable. Browser fixture uses real DOM but synthetic fullscreen and page lifecycle events; physical iPhone and actual back/forward cache are not established.
- Reproduction from repository root: `KUIPER_BROWSER=chromium,webkit python tools/satnav/kuiper-r07-dock-lifecycle-browser.py` after installing Python Playwright and the required browsers. To reproduce the old failure set KUIPER_DOCK_SOURCE=atlas/modules/g204-compact-dock.js. A system Chromium can be selected with KUIPER_CHROMIUM_EXECUTABLE.
- Inherited run 47260690993 passed Chromium and WebKit ORIENT17A jobs but skipped dock and unified application jobs. No full-app acceptance inferred.
- Next: run WebKit fixture, compose a new immutable generation with the new cartridge hash through the authorised integration lane, execute existing dock and unified-app regressions against that generation, and test real iPhone lifecycle. Do not change the V9.217 manifest or V9.197 production pointer.
- Documentation is partial: 22 substantive fragment rows, not the 1,000-line programme quota. Do not mark the milestone accepted.

Signed GPT-6.2 — The Course of Time.
