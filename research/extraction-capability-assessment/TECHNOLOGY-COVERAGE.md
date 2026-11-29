# Technology Coverage

Statuses: **Proven** (real Chrome), **Partial** (tested with limits), **Untested**,
**Unsupported** (negative evidence). Evidence paths relative to `research/`.

| Technology | Status | What works | What does not | Evidence |
|---|---|---|---|---|
| DOM / CSS | Proven | structure, computed styles, vars, images, clip-path, iframe same-origin | JS state, keyframes | `operational-verification/REGRESSION-REPORT.md`, `cdp-evidence-adapter/CHROME-VALIDATION.md` |
| CSS animations / transitions | Partial | computed `animation`/`transition` values sometimes inherited from style snapshot; class changes survive if in DOM | `@keyframes` not harvested; animation property not emitted in gap probe; no motion validation | `extraction-capability-assessment/evidence/css-shadow-gap.json` |
| SVG | Untested | SVG nodes would travel as DOM clone (code path exists) | no dedicated engine, no validation | no direct test; `CURRENT-ARCHITECTURE.md` notes Unknown |
| Canvas 2D | Partial | static compositor frame; offline | no drawing-loop replay, no 2D API hook | `browser-observability/evidence/canvas2d-cdp-events.json`, `intel/results.json` |
| WebGL1 | Unsupported | none tested | replay requests WebGL2; no WebGL1 test | `pointer-recovery/FINAL-DECISION.md` scope, `CURRENT-CAPABILITIES.md` |
| WebGL2 | Proven | generic command replay, live recipe, pointer surface, static fallback | state/texture feedback (light-follow) | `chrome-e2e/results.json`, `pointer-integration/results.json` |
| iframe (same-origin / srcdoc) | Partial | document clone, canvas freeze, DOM content | WebGL replay bypassed (`FrameContextBypass`); cross-origin denied | `operational-verification/CHROME-E2E.md`, `intel/results.json` |
| Shadow DOM | Unsupported | none | shadow content absent from extracted HTML in gap probe | `evidence/css-shadow-gap.json` (`hasShadowContent:false`) |
| Images / textures / external assets | Proven | data-URI embedding, offline artifacts, clip-path states | CDN Tailwind/Unicorn optional refs remain | `operational-verification/OFFLINE-VERIFICATION.md` |
| JavaScript-driven animations | Partial | WebGL commands recorded; DOM computed snapshot | general JS state, timers, framework state | `state-change-recovery/FINAL-FEASIBILITY.md` |
| Pointer-driven effects | Partial | Depth Image recipe + glass-reveal calibration | light-follow rejected; no general pointer→state channel | `chrome-pointer/results.json`, `non-webgl-investigation/FINAL-REPORT.md` |
| Scroll-driven effects | Untested | no scroll instrumentation in production recorder | no evidence | no test; Unknown preserved |
| State-driven / simulation | Unsupported | recorded stateful replay attempted for light-follow but visual motion not reproduced | no input→state channel, no transition reconstruction | `state-change-recovery/PROTOTYPE-REPORT.md` |
| WebSocket / network-dependent | Observability Only | CDP captures request/WS metadata in production adapter | no recovery from metadata | `cdp-evidence-adapter/CHROME-VALIDATION.md` |

## Coverage rule

A technology is not marked supported because a related code path exists; it is marked
Proven only when the corresponding Chrome result and evidence artifact exist.
