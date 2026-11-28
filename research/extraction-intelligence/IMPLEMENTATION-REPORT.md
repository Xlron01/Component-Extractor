# Extraction Intelligence — Implementation Report (Phase 1)

Implementation commit: `fbb48d9`. Baseline before it: `c6e11ef` → `abb1a4e` → `0581152`.
No engine was rewritten; the new layers call existing engines through their current APIs.

## What was added

| WP | Component | File | What it does |
|---|---|---|---|
| I01 | Unified Result Schema | `content/intelligence-core.js` (`createResult`, `STATUS`) | Additive result with per-capability statuses; keeps top-level `html`, `css`, `mode` |
| I02 | Detection Layer | `content/intelligence-core.js` (`classify`), `content/intelligence.js` (`gatherSignals`) | Detected / Suspected / Unknown per technology with evidence; no URL or element-name rule in general classification |
| I02 | Context evidence | `content/webgl-recorder.js` (`getContext` hook, `contexts` in dump) | Observes which canvas got which context without creating one |
| I03 | Strategy Planner | `content/intelligence-core.js` (`plan`) | Deterministic eligible/selected/rejected/missing requirements; frame context outranks canvas recovery |
| I04 | Orchestrator | `content/intelligence.js` (`orchestrate`, `window.suidExtract`) | Detect → plan → call `window.extractElementData` → validate → fallback record → unified result |
| I04 | Routing | `content/inspector.js` (`runExtraction`) | Uses orchestrator when present; falls back to legacy engine call |
| I05 | Validation | `content/intelligence-core.js` (`validateHtml`), `content/intelligence.js` (`runtimeProbe`, `mergeValidation`) | Static checks plus an offscreen iframe runtime probe (JS errors, frame changes, replay error) |
| I06 | Evidence Store | `content/intelligence.js` (`storeEvidence`) | Last 30 compact records in `chrome.storage.local['extractionEvidence']`; no images or large blobs |
| I07 | Diagnostics UI | `popup/index.html`, `popup/main.js`, `popup/style.css` | Capability badges, requirement notice, collapsed technical details |
| I01-I07 | Tests | `tests/intelligence.test.js` | 14 dependency-free `node --test` tests |

`background.js` now injects `intelligence-core.js` and `intelligence.js` alongside the
existing scripts (single-line change, `background.js:18`).

## Deliberate design decisions

1. **Legacy recipe isolated.** `legacyRecipeHint()` in `intelligence.js` keeps the old
   pathname/text gate verbatim; it is passed to the planner only as `recipeMatch`, never
   into `classify()`. Engine behaviour at `extractor.js:513-518` is untouched.
2. **No context guessing.** With no recorder log, a canvas is `Canvas2D: Suspected`, not
   WebGL2 Detected. Its strategy is `StaticCanvasRecovery` with `Requires Reload`, so the
   system never claims Live recovery without evidence.
3. **Frame context outranks canvas.** An accessible iframe selects `IframeRecovery` and
   records `FrameContextBypass` for the generic recorder as a rejected strategy.
4. **Static fallback preserved in the artifact.** The existing generic replay already
   embeds `<img data-suid-static-fallback>`; the orchestrator records its reveal as a
   fallback event when the runtime probe reports a replay error.
5. **Honest validation.** Visual equality is never auto-claimed: `visual` is
   `Not Tested` unless an external visual comparison is supplied. Motion becomes
   `Verified` only when the runtime probe observes changing frames.
6. **Compatibility.** `displayResult()` still sets `htmlCode.textContent` from `data.html`;
   old consumers of `{html, css, mode}` keep working. Result tests assert this.

## Deviations from the design docs (with reason)

| Design doc said | Implementation | Reason |
|---|---|---|
| `StaticWebGLRecovery` for any unarmed canvas | Added `StaticCanvasRecovery` | Without a recorder log the context type is unknown; naming the static path "WebGL" would itself be an unsupported claim |
| Validation should mark Visual `Verified` when element appears | `visual` stays `Not Tested` with `manualReviewRequired` | No automated visual comparison exists; a non-empty HTML string is not proof of visual recovery |
| Capability status `Not Applicable` in vocabulary | Present in `STATUS` but not emitted in this phase | No row was actually Not Applicable; emitting it would be synthetic |

## Commands

```
node --test tests/intelligence.test.js          # 14/14 pass (from repo root)
node intel_test.js                              # 13 end-to-end cases (external harness)
BROKEN_ASSETS=1 ONLY=liquid-swap-armed node intel_test.js
```

Evidence artifacts: `site-inspect/intel/results.json`, `results-broken.json`, and the
corresponding `.html` outputs.
