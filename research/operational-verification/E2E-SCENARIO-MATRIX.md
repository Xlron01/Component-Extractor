# WP-OV-03 — End-to-End Scenario Matrix

Harness: `site-inspect/intel_test.js`; results: `site-inspect/intel/results.json`.
Real Chrome subset: `chrome-e2e/results.json`. Failure cases: `intel/results-broken.json`,
`stability.json`.

| Case | Detection | Strategy | Executed/applied | Validation | Final result |
|---|---|---|---|---|---|
| depth-image (armed) | DOM/CSS/WebGL2/Mixed | `SpecializedLiveRecipe` | WebGLLive applied, generic not | motion Verified (harness), Partial (Chrome), interaction Partial | Partial / LiveRecipe |
| star-burst (armed) | DOM/CSS/WebGL2/Mixed | `GenericWebGLRecorder` | Generic applied | motion Verified, interaction Not Recovered | Partial / RecordedReplay |
| liquid-swap (armed) | DOM/CSS/WebGL2/Mixed | `GenericWebGLRecorder` | Generic applied | motion Verified, offline Partial | Partial / RecordedReplay |
| glass-reveal (armed) | DOM/CSS/WebGL2/Mixed | `GenericWebGLRecorder` | Generic applied | motion Verified | Partial / RecordedReplay |
| silk-waves (armed) | DOM/CSS/WebGL2/Mixed | `GenericWebGLRecorder` | Generic applied | motion Verified | Partial / RecordedReplay |
| mosaic-waves (armed) | DOM/CSS/WebGL2/Mixed | `GenericWebGLRecorder` | Generic applied | motion Verified | Partial / RecordedReplay |
| chroma-current (armed) | Iframe + WebGL2 Suspected/Mixed | `IframeRecovery` | FullDocumentCapture/Freeze applied | motion Static, `FrameContextBypass` recorded | Static |
| mesh-lettering (unarmed) | Iframe/Mixed | `IframeRecovery` | FullDocumentCapture/Freeze applied | motion Static | Static |
| glyph-lottery (unarmed) | Iframe/Mixed | `IframeRecovery` | FullDocumentCapture only | motion Not Tested | Partial |
| comparison-slider (unarmed) | DOM/CSS | `DomCssExtraction` | ImageAsset + Tailwind + Flattening | motion Not Tested | Partial |
| staggered-text (unarmed) | DOM/CSS | `DomCssExtraction` | Tailwind + Flattening | motion Not Tested | Partial |

## Deliberate failure cases

| Case | What happened | Correct fallback? |
|---|---|---|
| Corrupted texture (`BROKEN_ASSETS=1`, liquid-swap armed) | `GL error during frame: 1281` → `runtime=Failed`, `ReplayFailure`, `StaticImageRecovery:Applied`, static image visible | ✅ |
| Missing image inputs (recipe image fetch unavailable, stability run) | recipe selected but not applied; `CanvasFreezeProcessor` applied; status Static | ✅ |
| Unarmed WebGL (star-burst) | `Requires Reload`, static frame, no replay markers, generic rejected `MissingRuntimeState` | ✅ |
| WebGL inside iframe (chroma-current armed) | generic rejected `FrameContextBypass`; no generic replay marker; static iframe frame | ✅ |
| Replay fails after extraction | same as corrupted texture: artifact exists but fallback replaces canvas | ✅ |

## Coverage count

11 normal cases + 5 failure cases = 16 end-to-end scenarios. All selected the expected
strategy and recorded an execution trace. No scenario reported a JS exception in the
popup or page (except the Tailwind CDN dev warning).

## Not tested here

Cross-origin iframe (browser denies access), WebGL1, SVG engine, genuine interaction of
generic replay, visual equality automation.
