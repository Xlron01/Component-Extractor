# WP-PB-05 — Confounding, Models and Held-out Tests

Evidence: `evidence/*-run*-analysis.json`, `evidence/heldout-observations.json`,
`evidence/replay-evidence.json`.

## The confounding that was fixed

Earlier research correlated `uTime` with pointer position because both increased
monotonically during the recording. Here:

- the held-out X/Y position was moved to **0.35**, not the midpoint 0.5;
- two competing predictors were compared: interpolation by timestamp vs interpolation by
  normalized position;
- F reran positions in a seeded random order;
- E revisited the same position at a later time.

Result: `uTime`, `uWobbleTime`, `uWaveTime`, `uGrainTime` are explained by the time model,
not by the position model, despite changing whenever the pointer moved.

## Affine vs piecewise lookup (held-out positions)

Predictions use only B1/B2 (and C1/C2) training points; held-out observations come from
`heldout.js` on the live pages.

| Effect / uniform | Held-out fx/fy | Affine prediction | Piecewise lookup | Observed (settled) | Error |
|---|---|---:|---:|---:|---|
| glass `uPointer#0` | 0.6 / 0.6 | 0.153 | 0.202 | 0.1975 | **0.0045** |
| glass `uPointer#0` | 0.7 / 0.3 | 0.286 | 0.366 | 0.3963 | 0.030 |
| glass `uPointer#0` | 0.45 / 0.65 | 0.066 | -0.043 | -0.0909 | 0.048 |
| glass `uPointer#1` | 0.6 / 0.6 | -0.162 (from C) | -0.162 | -0.1975 | 0.035 |
| depth `uLight#0` | 0.6 / 0.6 | 0.285 | 0.397 | 0.3874 | **0.009** |
| depth `uLight#1` | 0.6 / 0.6 | -0.171 | -0.171 | -0.1758 | 0.005 |
| star `uTime` | any | time model wins | n/a | increases with time | pointer model rejected |

Piecewise lookup with a small number of intervention points is simpler and more accurate
than a global affine fit here. No nonlinear polynomial was justified by the held-out
errors; smoothing was handled at replay time with per-frame interpolation.

## Confidence categories used

| Category | Meaning | Occurrence |
|---|---|---|
| Causally Supported (pointer) | position model wins, held-out error small, 3/3 runs | glass `uPointer#0/#1`, depth `uLight#0/#1` |
| Repeatable but Partially Explained | pointer model wins but held-out error >10% of range | glass `uPointer#0` (0.097 vs 1.28 range) |
| Smoothed / history-affected | same position differs at later time beyond noise | glass `uPointer#1`, depth `uLight#1` |
| Time-confounded | time model wins despite pointer motion | all `*Time`, `uTime`, `iTime` |
| Ambiguous | neither model reliable | liquid `uMix` (held-out error 55% of range) |
| No dependency detected | constant / no response | `uLight#2`, colors, resolutions |

No result was forced into `Not Applicable`; a category was emitted only when its test was
actually performed.
