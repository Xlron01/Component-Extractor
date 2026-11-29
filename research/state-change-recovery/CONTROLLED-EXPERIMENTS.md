# WP-SCR-04 — Controlled Interventions

Script: `state-change/experiments.js`; raw runs: `evidence/runs/light-follow-main.json`,
`-reset.json`, and the same for the other targets. Phase summaries:
`evidence/runs/*-analysis.json`.

## Phases A-J

| Phase | Intervention | Purpose |
|---|---|---|
| A | stationary pointer, 1500 ms | time-only baseline |
| B | horizontal X sweep at fixed Y | isolate X response |
| C | vertical Y sweep at fixed X | isolate Y response |
| D | diagonal movement | combined path |
| E | same position 3× at later times | repeatability / accumulated state |
| F | randomized order of 4 positions | break order/time confound |
| G | return to an earlier position after different state | path dependence |
| H | fresh page between experiment sets | reset/reload control |
| I | identical path with short waits (180 ms) | elapsed-time confound |
| J | different paths with similar elapsed times | path vs time separation |

## Results

### light-follow
- No pointer-dependent WebGL state call was found in any phase: `texSubImage2D=0`,
  `bufferSubData=0`, `texImage2D=0` after init in every phase.
- FBO binds scale with phase duration (A 559, B 897, C 715, G 689) — time-driven multi-pass
  simulation, not input-driven uploads.
- `uVelocity ∈ {0,1}` in all phases; no correlation with X/Y.
- Identical pointer path → identical screenshot (MAD 0 under paired control).
- Different pointer path → MAD 0.243, but the difference is not explainable by any captured
  WebGL parameter.

### liquid-swap / star-burst / staggered-text
- liquid-swap: draws continue across all phases; no per-phase texture uploads; prior
  production log shows FBO creation at setup only.
- star-burst: `uTime` monotonic across A-J; no pointer-linked state.
- staggered-text: no canvas, no WebGL state.

## Causality conclusion

| Possibility | Verdict for light-follow |
|---|---|
| Direct input response in a numeric uniform | **Rejected** — no correlated uniform |
| Time-only simulation | **Supported** for all captured WebGL state |
| Accumulated / path-dependent state | Visually supported (different paths → different frames) but not explainable from captured state |
| Input-dependent texture updates | **Rejected** — zero post-init uploads |
| Non-deterministic behavior | **Rejected** under identical timing (MAD 0) |

Correlation alone was not used: paired identical-path controls separate timing noise from
input effects. The unresolved mechanism lies outside the recorded WebGL API surface.
