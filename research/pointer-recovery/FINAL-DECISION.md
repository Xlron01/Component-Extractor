# WP-PB-09 — Final Technical Decision

Phase scope honoured: no production engine modified, no Generic Recorder integration,
no recipes, no WebGL1/SVG/iframe extension, no State-change Recording.

## 1. Can Pointer→Uniform be inferred generally?

**Partially, yes.** Causal inference works when the pointer is applied directly to a
numeric uniform. It does not work when pointer data is uploaded into a texture or when
the effect is driven by JS state outside uniforms.

## 2. Share of cases explained

Tested effects: 8 (2 pointer-driven uniform cases + 4 negative/ambiguous + 2 screening).
- Causally explained: 2/8 (`glass-reveal`, `depth-image` reference).
- Correctly rejected: 4 (`star-burst`, `mosaic`, `liquid-swap`, `staggered-text`).
- Out of scope by mechanism: 1 (`light-follow`, texture feedback).
- No uniform data: 1 (`cursor-wave`).

Among effects that actually had a pointer-dependent numeric uniform, inference succeeded
in 2/2. Among all screened WebGL effects it was 2/6.

## 3. Ambiguous cases

- `liquid-swap` `uMix`: intervention range exists but held-out error is 55% of range; no
  relation claimed.
- `light-follow`: pointer effect reaches a texture, not a uniform; needs a different
  recorder.
- `cursor-wave`: no uniform setter calls captured by the instrument.

## 4. Relationship types recovered

Affine-like (normalized X/Y → uniform components), piecewise lookup (best held-out
accuracy), and smoothed responses (per-frame interpolation, 0.18 factor in the
prototype). No nonlinear polynomial was needed; no history-dependent model was proven.

## 5. Can pointer response coexist with time animation?

Yes. The prototype leaves all recorded frames and `uTime`-like uniforms unchanged and
overrides only discovered location ids. Frame hashes continued changing while the pointer
was stationary (`evidence/replay-evidence.json`).

## 6. Math model or recorded response surface?

Use a **small recorded response surface** (piecewise lookup over intervention points),
not a global closed-form equation. Affine fit held-out error was 0.044–0.285; piecewise
was 0.005–0.048.

## 7. Extra data cost

- Full experiment raw JSON: ~2.4 MB for 12 runs + controls (research evidence only).
- A production recording would need the pointer-event fields plus intervention points:
  for the tested effects, ~8 numeric pairs per discovered uniform component (<1 KB),
  in addition to the existing ~24–48 KB command log.
- Prototype replay HTML: ~333 KB including embedded fallback PNG and photo.

## 8. Replay-time cost

One normalized-coordinate computation and one piecewise interpolation per discovered
component per frame, plus a constant number of `uniform*` calls. No extra draw calls,
textures or framebuffer passes. Memory: a handful of floats per override.

## 9. Generalization limits

Only numeric uniforms directly set per frame and attributable to a program/location are
inferable. Texture-fed simulation, material swaps, DOM/CSS-driven visuals and
event-handler state changes require other strategies. Multi-canvas attribution,
DPR changes and CSS-rotated canvases were not tested. No element name, URL, pathname or
recipe was used for any inference decision.

## 10. Worth integrating into production architecture?

**Yes, as an explicitly scoped optional strategy — not as a replacement.** Proposed
integration plan (separate phase, not executed here):

1. Add optional pointer-event capture to `webgl-recorder.js` (same fields as the
   prototype) and add `name`/`program` to uniform setter log entries.
2. On arming, run a short controlled calibration (A/B/C + held-out) for the selected
   canvas; store a response surface keyed by `program+location`, never by name alone.
3. Extend the replay builder with the prototype's override dispatcher, leaving the
   recorded frame loop intact.
4. Add result statuses without conflating capabilities:
   `Interaction Not Tested`, `Not Recovered`, `Pointer Input Detected`,
   `Pointer Dependency Partially Recovered`, `Pointer Interaction Verified`,
   `Interaction Failed`. Each requires its own evidence (intervention + held-out +
   new-input replay). Never mark Verified for a replayed mouse path.
5. Keep the existing static fallback when calibration or replay fails.

## Closing statement

Feasibility is proven for direct pointer→uniform relationships: a new synthetic input
changed the replayed WebGL result at held-out positions while time animation continued,
offline. The boundary is equally proven: texture-feedback and state-changing effects are
outside Uniform Inference and need a State-change Recorder or equivalent.
