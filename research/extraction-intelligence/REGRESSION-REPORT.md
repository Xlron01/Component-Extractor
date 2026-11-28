# Regression Report — Extraction Intelligence Phase 1

## Unit tests

`node --test tests/intelligence.test.js` from repo root: **14 tests, 14 passed, 0 failed**.
Covers status vocabulary, detection variants (canvas in iframe, multi-canvas, mixed,
insufficient signals), planner determinism (recipe precedence, log requirement,
frame bypass, cross-origin, unarmed canvas), result serialization/backward
compatibility, and HTML validation statuses.

## End-to-end system cycle (13 cases)

Harness injects `intelligence-core.js`, optional `webgl-recorder.js`, `extractor.js`,
`intelligence.js` with a mocked background (`captureCanvas`, `fetchImageAsDataUrl`) and
calls `window.suidExtract(target)`. Full records: `site-inspect/intel/results.json`.

| # | Component | Recorder armed | Selected strategy | Expected | Component status | Match |
|---|---|---|---|---|---|---|
| 1 | depth-image | yes | `SpecializedLiveRecipe` | recipe | Partial | ✅ |
| 2 | star-burst | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 3 | star-burst | no | `StaticCanvasRecovery` | static + reload | Requires Reload | ✅ |
| 4 | liquid-swap | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 5 | glass-reveal | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 6 | grain-wave | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 7 | silk-waves | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 8 | mosaic-waves | yes | `GenericWebGLRecorder` | generic | Partial | ✅ |
| 9 | chroma-current | yes | `IframeRecovery` | iframe | Static | ✅ |
| 10 | mesh-lettering | no | `IframeRecovery` | iframe | Static | ✅ |
| 11 | glyph-lottery | no | `IframeRecovery` | iframe | Partial | ✅ |
| 12 | comparison-slider | no | `DomCssExtraction` | DOM/CSS | Partial | ✅ |
| 13 | staggered-text | no | `DomCssExtraction` | DOM/CSS | Partial | ✅ |

**13/13 selected the expected strategy.** No case reported a JS exception.

## Required behaviours (WP-I08)

1. Depth Image recipe wins over generic: eligible contains both, `selected=SpecializedLiveRecipe`,
   `evidence.markers.recipe=true, generic=false`. ✅
2. Armed WebGL with a log selects `GenericWebGLRecorder`: cases 2, 4-8. ✅
3. Unarmed WebGL never claims Live: case 3 → `StaticCanvasRecovery`,
   `requiresReload=true`, limitation "recorded replay only" not applied because no replay happened. ✅
4. Failed replay falls back to static: `BROKEN_ASSETS=1` liquid-swap → `runtime=Failed`,
   `failureReasons=['ReplayFailure']`, fallbacks include `GenericWebGLRecorder:Failed`
   and `StaticImageRecovery:Applied`, artifact kept the static fallback image. ✅
5. iframe does not hide inner techniques: chroma-current detection =
   `DOM:Detected, CSS:Detected, WebGL2:Detected, MixedRendering:Detected`,
   strategy `IframeRecovery`; generic replay explicitly rejected with `FrameContextBypass`. ✅
6. Partial detection does not skip fallback: cross-origin unit test keeps
   `DomCssExtraction` and `StaticImageRecovery` eligible even with `InaccessibleIframe`. ✅
7. Old engines unchanged: `content/extractor.js` was **not** modified in this phase;
   only routing (`inspector.js`), injection list (`background.js`) and recorder's additive
   context hook changed. ✅
8. Reports distinguish Static / recorded replay / interaction:
   - Static case: `motion=Static`, `interaction=Not Recovered`.
   - Generic replay: `motion=Verified`, `interaction=Not Recovered`.
   - Depth Image recipe: `motion=Verified`, `interaction=Partial`.
   ✅

## Multiple eligible strategies

Armed depth-image eligible list:
`SpecializedLiveRecipe, GenericWebGLRecorder, StaticWebGLRecovery, DomCssExtraction,
StaticImageRecovery` — planner chose the first and excluded the rest via
`exclusiveWith`. Armed star-burst eligible list contained generic, static WebGL, DOM/CSS
and static image; planner chose generic. No conflicting engines ran on the same node.

## Backward compatibility

Every end-to-end result had `compat.hasHtml=true`, `hasCss=true`, `mode` present and
`schemaVersion=1`. The popup still renders the HTML into the existing `<pre>`.
