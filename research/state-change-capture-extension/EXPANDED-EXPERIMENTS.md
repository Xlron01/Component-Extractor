# WP-SCE-04 — Expanded Experiments (light-follow)

Script: `site-inspect/capture-extension/expanded.js`; raw trials in
`evidence/runs/light-follow-*.json`; summary in `evidence/runs/expanded-summary.json`.

## Conditions and trials

| Condition | Trials | Description |
|---|---:|---|
| A | 3 | pointer stationary, simulation advances |
| B | 3 | horizontal X change at fixed Y |
| C | 3 | vertical Y change at fixed X |
| D | 1 | diagonal path |
| E | 3 | repeated identical position |
| F | 1 | randomized order |
| G | 3 | return to earlier position after different state |
| I | 1 | minimal elapsed-time movement |
| J | 1 | different paths, similar elapsed time |
| X3 | 1 | movement followed by controlled pause |
| X7 / X7b | 3 + 3 | same endpoint reached by two different paths |
| X9 | 3 | randomized order, repeated |

Total: 30 independent trials, 0 log drops, 0 instrument errors. Call counts per trial
20k–36k, pointer events 6–25.

## Aggregate across all 30 trials

| Candidate operation | Occurrences |
|---|---:|
| `copyTexImage2D` | **0** |
| `copyTexSubImage2D` | **0** |
| `blitFramebuffer` | **0** |
| `readPixels` | **0** |
| `texSubImage3D` / `copyTexSubImage3D` / `framebufferTextureLayer` | **0** |
| `texSubImage2D` after initialization | **0** |
| any `uniform*fv` | **0** |
| texture object ids used | identical set `{32,34,36,38,40,42,44,46}` in A/B/C/X7/X7b |
| framebuffer object ids used | identical set `{33,35,37,39,41,43,45,47}` |
| program ids used | identical set `{11,14,8,17,20,5,29}` |

## Result

Every newly instrumented channel that could carry pointer-derived state occurred **zero**
times. The channels that did occur (texture/FBO/program ping-pong, scalar uniforms) had
identical object sets and argument values across pointer paths, including trials that
reached the same endpoint by different routes (X7 vs X7b) and repeated positions after
accumulated state (E, G).

Temporal association exists (`input` numbers attach calls to pointer events), but no
argument or object choice changed with pointer position. Therefore no input-dependent
state mutation is observable within the WebGL instrumentation boundary.

## Notes on timing

Identical call counts were often observed between trials (e.g. B t1/t2 both 26,574 calls),
which supports deterministic, time-driven structure. Variations in total calls across
trials correlate with elapsed time, not with the pointer path.
