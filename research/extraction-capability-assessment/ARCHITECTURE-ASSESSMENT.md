# Architecture Assessment

## Responsibility distribution

| Layer | Current role | Verdict |
|---|---|---|
| Detection | classifies DOM/CSS/canvas/WebGL/iframe + capabilities/evidence | sound, but no Shadow DOM/scroll/WebGL1 signals |
| Planner | deterministic eligible/selected/rejected, recipe priority | sound; one plan per subtree, not per nested canvas |
| Extraction | processors mutate clone; existing engines untouched | sound |
| Recovery | generic replay, recipe, numeric pointer surface | sound within proven scope; no state recovery |
| Validation | runtime probe, capability statuses, honest Visual=Not Tested | sound |
| Observability | CDP adapter post-result, additive only | sound; deliberately not used for decisions |

## Capabilities present but under-used

- CDP evidence (network/WS/SW) is captured but never used to classify offline dependencies
  beyond the HTML URL scan — by design, but a future validation improvement could use it.
- `Not Applicable` exists in STATUS but is never emitted; no false usage.
- Paired visual diff machinery exists only in research harnesses, not in the product validator.

## Duplication / overlap

- `StaticCanvasRecovery`, `StaticWebGLRecovery` and `StaticImageRecovery` overlap in intent;
  marker attributes (`data-suid-canvas-freeze`, `data-suid-static-fallback`) are scattered
  across processors. A naming/attribute cleanup could reduce confusion without changing
  behaviour.
- Two replay builders exist: production (`extractor.js`) and research prototype
  (`site-inspect/pointer/`). Only production is shipped; no risk to users.
- Recipe gate still uses pathname/text (`extractor.js:legacyRecipeHint`), intentionally
  isolated from the general classifier.

## Paths that bypass the orchestrator

- Mode A (`extractFullDocument`) still skips the processor pipeline; recorded as
  `FrameContextBypass`, not hidden.
- `webgl-recorder.js` is registered at `document_start` outside the inspect flow; necessary
  for setup capture.
- CDP adapter attaches from popup directly; result association happens after extraction.

## Over-claim audit

No examined result labels replay as interactive. Interaction Verified requires a new pointer
input changing the replay state (`chrome-pointer` evidence). Visual remains Not Tested unless
external manual comparison is supplied. Static results keep `motion=Static`.
`component=Partial` is a coarse summary, but capability rows remain explicit.

## Opportunity without engine rewrite

1. Extend DOM/CSS style harvesting to include `@keyframes` and Shadow DOM traversal.
2. Feed iframe recorder logs into the existing Generic Replay builder via the frame context.
3. Reuse existing validation probes for CDP-derived dependency classification (optional).
