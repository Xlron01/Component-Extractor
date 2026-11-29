# WP-PRI-09/10 — Regression & Failure Recovery

## Regression after integration

| Suite | Result |
|---|---|
| `node --test tests/intelligence.test.js` | 17 passed / 0 failed |
| 13-case extraction harness | all 13 selected the same strategies as before this phase |
| 4-case real Chrome harness | depth-image recipe, unarmed Requires Reload, armed generic, iframe — all unchanged |
| Pointer-specific 6-case harness | 6/6 expected strategy selected |
| Chrome calibration full path | PASS (see CHROME-INTEGRATION.md) |

Pre-existing strategies from before this phase:
`SpecializedLiveRecipe`, `GenericWebGLRecorder`, `StaticCanvasRecovery`,
`StaticWebGLRecovery`, `IframeRecovery`, `DomCssExtraction`, `StaticImageRecovery`.
All remain eligible and reachable. `PointerResponseRecovery` only enters when a verified
calibration exists, and loses to `SpecializedLiveRecipe` (proven by depth-image case).

## Deliberate failures

| Failure | Result |
|---|---|
| Corrupted texture in calibrated artifact | GL 1281 → static fallback shown, canvas hidden, error recorded |
| Time-only effect (star-burst, silk-waves) | calibration Failed, pointer strategy rejected, generic replay preserved |
| Ambiguous effect (liquid-swap) | calibration Failed, no pointer claim |
| No arm / no pointer data | `Calibration Unsupported`, ordinary generic replay |
| Replay setup error 1280 | recorded warning, replay continues (no silent fallback) |
| WebGL2 unavailable | `fail()` reveals static fallback (unchanged path) |

## Files changed in this phase (production)

`background.js`, `content/webgl-recorder.js`, `content/pointer-response.js` (new),
`content/extractor.js`, `content/intelligence-core.js`, `content/intelligence.js`,
`content/inspector.js`, `popup/index.html`, `popup/main.js`, `tests/intelligence.test.js`.

No engine was rewritten: changes are additive recording fields, one optional replay
parameter, one new strategy entry, and UI/status plumbing.
