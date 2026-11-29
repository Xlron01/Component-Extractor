# WP-CDP-08/10 — Regression Report

## Unit tests

`node --test tests/cdp-adapter.test.js tests/intelligence.test.js` → **24 passed / 0 failed**.
Covers: Disabled default, permission required/denied, attach failure isolation, sanitization,
bounded buffer, SW target filtering, detach, result backward compatibility, planner priority,
pointer calibration.

## Existing suites (unchanged behaviour)

- 13-case extraction harness: strategies unchanged (`SpecializedLiveRecipe`,
  `GenericWebGLRecorder`, `StaticCanvasRecovery`, `IframeRecovery`, `DomCssExtraction`).
- 4-case real Chrome harness: depth-image recipe, unarmed Requires Reload, armed generic,
  iframe — all unchanged.
- Pointer integration harness: `PointerResponseRecovery` still wins only with verified
  calibration; depth-image still recipe.

## Chrome regression with adapter

With observability disabled, denied, enabled and cancelled, all tested pages kept the same
strategy and badge: `DomCssExtraction` / `Partial`. No CDP failure converted a successful
extraction into a failed one.

## Compatibility contract

`result.html`, `result.css`, `result.mode`, detection/strategy/status fields are unchanged.
New fields are additive: `operationId`, `browserObservability`, compact evidence-store entry.
