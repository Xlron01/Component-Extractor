# WP-SCE-05 — Negative Controls

Targets: `star-burst`, `mosaic-waves`, `liquid-swap`, `staggered-text`.
12 trials each for the first three (A, B, X7, X9 ×3); staggered-text had no canvas.

## Aggregate results

| Target | Trials | copyTex | blit | texSub | uniform*fv | readPixels | Canvas |
|---|---:|---:|---:|---:|---:|---:|---|
| star-burst | 12 | 0 | 0 | 0 | 24 (`uniformMatrix4fv`) | 0 | yes |
| mosaic-waves | 12 | 0 | 0 | 0 | 0 | 0 | yes |
| liquid-swap | 12 | 0 | 0 | 24 | 24 (`uniformMatrix4fv`) | 0 | yes |
| staggered-text | 12 | 0 | 0 | 0 | 0 | 0 | no |

## Timing check

All `uniformMatrix4fv` and `texSubImage2D` occurrences in star-burst and liquid-swap happened
**before the first pointer event** of each trial (e.g. t=1181 vs pointer t=4216; t=1753 vs
3541). They are initialization, not input responses.

## Purpose achieved

Ordinary time-driven WebGL activity exists in these controls (draws, FBO binds, scalar
uniforms such as `uTime`/`iTime`) and was not misclassified as pointer-dependent: no control
showed a pointer-dependent change in any newly instrumented channel. This supports treating
the light-follow null result as a genuine absence of observable channel, not an artifact of
the instrument.

## Caveat

`staggered-text` has no canvas, so it is a static DOM control; it cannot exercise WebGL hooks
but confirms the instrument does not invent GPU activity where none exists.
