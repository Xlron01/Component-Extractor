# WP-PB-04 — Uniform Analysis Results

Evidence: `evidence/analysis-summary.json`, `evidence/*-run*-analysis.json`,
`evidence/heldout-observations.json`.

## Identities used

Uniforms were keyed by `name@programId`, never by name alone. Components of vector
uniforms were analysed separately (`#0`, `#1`, `#2`) and associated with their location
id and program id from the same recording.

## Classification across three runs

| Effect | Uniform / component | Stable classification | Evidence |
|---|---|---|---|
| depth-image (reference) | `uLight@2#0` | PointerX (PartiallyExplained / Smoothed in some runs) | X intervention range ≈ 2.2; position-model error ≈ 0.17–0.30 vs time-model error ≈ 3.4–3.8; repeat error ≈ 0.007–0.13 |
| depth-image | `uLight@2#1` | PointerY (SmoothedResponse) | Y intervention range ≈ 1.0; position error 0.038 vs time error 1.7; repeat error 0.08 |
| depth-image | `uLight@2#2` | NoDependencyDetected | constant 1.2 in all phases |
| glass-reveal | `uPointer@2#0` | PointerX + PartiallyExplained (3/3) | X range 1.28; position error 0.097 vs time error 2.13 |
| glass-reveal | `uPointer@2#1` | PointerY (SmoothedResponse) | Y range 1.05; position error 0.018 vs time error 1.90 |
| glass-reveal | `uWobbleTime`, `uWaveTime`, `uGrainTime` | TimeOnly | values increase monotonically across phases; no X/Y response above noise |
| liquid-swap | `uMix@2#0` | Ambiguous (3/3) | X range 0.73 but held-out position error 0.40 (55% of range); time error 0.82 — neither model reliable |
| star-burst (negative) | `uTime@2#0` | TimeOnly | increases monotonically; no X/Y response |
| mosaic (screening) | `iTime@2` | TimeOnly | time drift only |

## Relationship forms observed

- **Affine-like**: `uPointer.x` and `uLight.x/y` approximate a linear map of normalized
  canvas coordinates, with residual error from smoothing and coordinate conventions.
- **Smoothed response**: `uPointer.y` and `uLight.y` lag the intervention; same position
  revisited later differs by ~0.05–0.08, far above stationary noise (~0.0001–0.008).
- **No confirmed dependency**: `uMix`, `uLight.z`, all constants, and all `*Time`
  uniforms under pointer intervention.
- **Nonlinear / history-dependent**: no case required a nonlinear model to explain the
  held-out data; smoothing was handled by per-frame interpolation in the replay prototype.

No uniform was labelled pointer-driven purely because its name contained "pointer" or
"light"; labels came from intervention results.
