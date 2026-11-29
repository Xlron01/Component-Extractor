# WP-PB-07 — Generalization Results

## Elements tested

| Effect | Role | Uniform result | Pointer replay tested? |
|---|---|---|---|
| `depth-image` | known interactive reference | `uLight#0/#1` causally pointer-driven via interventions (not from its recipe) | yes, prototype responded to new input |
| `glass-reveal` | candidate, used to build the model | `uPointer#0/#1` causally pointer-driven, 3/3 runs | yes, held-out inputs worked |
| `liquid-swap` | candidate | `uMix` **Ambiguous** | no — no causal claim, no override |
| `star-burst` | negative control (time-only) | `uTime` TimeOnly | no override; no false interaction claim |
| `mosaic` | extra negative control | `iTime` TimeOnly | no |
| `staggered-text` | static/DOM control | no canvas | not applicable |
| `light-follow` | limitation case | pointer appears to feed a fluid **texture** (`uVelocity` sampler) rather than a coordinate uniform | no — outside uniform inference |
| `cursor-wave` | screening | no uniform setter calls captured | no |

## Success criteria audit

| Criterion | Result | Evidence |
|---|---|---|
| Causal (not merely time-correlated) detection | PASS for glass `uPointer`, depth `uLight`; time vs position models compared | `CONFOUNDING-ANALYSIS.md`, analysis JSON |
| Correct identification of responsive uniforms | PASS (program+location identity, not name) | `UNIFORM-ANALYSIS.md` |
| Repeatable across runs | PASS (3/3 for glass; depth reference 3/3 with smoothing variants) | `evidence/analysis-summary.json` |
| Held-out prediction | PASS with piecewise lookup (errors 0.005–0.05) | `MODEL-COMPARISON.md`, heldout JSON |
| Replay accepts new input | PASS for 2 prototypes | `evidence/replay-evidence.json` |
| Time animation preserved | PASS (frame hashes change with pointer still) | same |
| No false response in time-only test | PASS — star-burst has no override state | same |
| Offline | PASS — 0 blocked/external requests in prototypes | same |
| Existing engines/recipes untouched | PASS — no production file changed in this phase | git status/history |

## Limits of the generalization claim

Only **one** previously unrecognised pointer-driven effect (`glass-reveal`) was found and
used to build the model; `depth-image` was already known interactive and served as a
reference. No third generic uniform-driven effect was discovered despite screening
several candidates. Therefore the result demonstrates feasibility, **not** broad coverage.
The pipeline correctly rejected `liquid-swap` and all time-only effects instead of
inventing relationships.

## Where uniform inference ends

`light-follow` shows pointer input feeding a velocity texture in a multi-pass simulation.
There is no coordinate uniform to infer; recovering it would require State-change or
texture-input recording, which is explicitly out of scope here.
