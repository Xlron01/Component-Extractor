# WP-PRI-04 — Response Surface

Implemented in `content/pointer-response.js`: `pointsFor`, `predict`, `calibrate`,
`toDispatcherModel`.

## Representation

For each discovered uniform component, a small array of `[normalizedPosition, value]`
points is built from pointer-matched uniform samples. Positions are bucketed at 0.05
resolution; values in a bucket are averaged. Interpolation is piecewise linear;
outside the recorded range the model **clamps** to the nearest endpoint — this is the
decision supported by the research (no reliable extrapolation was demonstrated).

- Coordinate normalization: `(clientX - rect.x) / rect.width`, Y likewise, clamped to [0,1].
- Canvas rect comes from the pointer event snapshot (handles page scroll and CSS
  transforms through `getBoundingClientRect`).
- DPR is recorded but does not affect normalized coordinates; CSS pixels are used.
- Canvas resize: rect is re-read at each event, so a resized canvas changes normalization;
  the stored model points remain in normalized space and stay valid.
- Boundary behaviour: clamp, recorded in the result as `BoundaryHandling: Clamp`.

## Acceptance rules

- require ≥4 samples and ≥3 distinct positions spanning ≥0.3 of the canvas;
- value range must exceed 3× noise;
- leave-one-out interpolation error must be <20% of value range **and** lower than a
  competing time-only model — this is what rejects `uTime`-style confounds;
- `Calibration Verified` when error ≤20% range, otherwise `Ambiguous`.

## Cost

The verified production model for glass-reveal contained 1 override with 1 axis and a
few points (<1 KB). Replay cost is one `lerpPoints` scan plus one smoothing step per
override component per frame; no extra draw calls or textures. Evidence:
`evidence/pointer-integration-results.json` and `evidence/chrome-pointer-results.json`.
