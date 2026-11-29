# WP-PRI-07 — Production Validation Report

Harness evidence: `evidence/pointer-integration-results.json`; Chrome evidence:
`evidence/chrome-pointer-results.json`; fallback: `evidence/fallback-test.json`.

| Case | Calibration | Selected strategy | Interaction | Expected outcome |
|---|---|---|---|---|
| glass-reveal (calibrated) | Verified, 151 samples | `PointerResponseRecovery` | **Verified** | ✅ new pointer input changed override state; time frames advanced |
| depth-image (calibrated) | Verified | `SpecializedLiveRecipe` | Pointer Dependency Detected | ✅ recipe priority preserved; no generic override replaced it |
| star-burst (calibrated) | Failed | `GenericWebGLRecorder` | Partial | ✅ no false pointer response |
| liquid-swap (calibrated) | Failed | `GenericWebGLRecorder` | Partial | ✅ ambiguous case rejected |
| silk-waves (calibrated, new) | Failed | `GenericWebGLRecorder` | Partial | ✅ unseen element produced no invented interaction |
| glass-reveal (unarmed) | Unsupported | `GenericWebGLRecorder` | Partial | ✅ no calibration data, no claim |

## Validation criteria

- New positions: Chrome artifact driven at (0.8, 0.75), a position not in the harness
  calibration sequence → `imageChanged=true`, `pointerStateChanged=true`, 194 frames.
- Time continuity: harness and Chrome both show `motion=Verified` with frames advancing.
- Negative controls: no override state and no interaction Verified on time-only effects.
- Calibration boundaries: clamping is used; no extrapolation claim.
- Offline: Chrome artifact page blocked all external requests; replay and pointer still worked.
- Static fallback: corrupted texture → GL 1281 → fallback visible, canvas hidden, failure
  recorded in `window.__suidReplayError` (`evidence/fallback-test.json`).
- Existing paths: `depth-image` still used its recipe; unarmed WebGL still `Requires Reload`;
  iframe cases still `IframeRecovery`.

## Unit tests

`node --test tests/intelligence.test.js` → **17 passed / 0 failed**, including new tests for
recipe priority over pointer calibration, pointer surface determinism, and rejection of
insufficient/time-only data.
