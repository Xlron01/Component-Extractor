# WP-SCR-09 — Final Feasibility Decision

No production code was modified in this phase. Decisions are based on raw runtime evidence
in `evidence/`.

## Decision matrix

| Mechanism | Detected | Recorded | Offline Replay | New Input Recovery | Status |
|---|---|---|---|---|---|
| Texture content updates (`texImage2D`/`texSubImage2D`) | calls + ids + bytes; no post-init uploads in light-follow | yes when calls exist | yes in principle | not demonstrated | **ACCEPT PARTIAL** (record/replay only) |
| `copyTexImage2D` / `copyTexSubImage2D` | **no** — not hooked | no | no | no | **NOT PROVEN** |
| Texture switching (bind/unit/replace) | calls + ids | yes | yes | no model for input→choice | **ACCEPT PARTIAL** |
| Framebuffer / render targets (ping-pong) | binds + attachments | yes | calls replay, visual state did not advance in prototype | no | **NOT PROVEN** |
| Buffer / geometry updates | calls + bytes | yes | yes in principle | no input→bytes model | **ACCEPT PARTIAL** |
| Program / material changes | shaders, programs, uniforms, state | yes | yes | only numeric uniform override already covered | **ACCEPT PARTIAL** |
| Simulation state (velocity, particles, feedback, history) | observable as GPU pass structure, not as semantic transition | trajectory recorded | stateful replay attempted; visual motion not reproduced | **not achieved** | **REJECT** (for interactive recovery) |

## Answers to the mission questions

- **Which mechanisms are recoverable?** Call-level state mutations are recordable and
  replayable offline (texture uploads, binds, buffers, programs, uniforms).
- **Which require additional recording?** GPU copies (`copyTex*`, blit), semantic tagging of
  state textures, and any JS-side input→state writes.
- **Which can be replayed deterministically?** The command stream, yes; the visible
  multi-pass simulation of `light-follow` was not faithfully reproduced in the prototype.
- **Which remain unsupported?** Interactive state recovery, simulation transition
  reconstruction, WebGL1, cross-origin iframe, GPU-copy-based effects.

## Why light-follow is rejected for interactive recovery

Runtime evidence shows: no post-init texture uploads, no pointer-correlated uniform,
`uVelocity` toggles only 0/1 as a ping-pong sampler, DOM unchanged, identical pointer paths
produce identical output while different paths differ. The input influence exists visually
but is not visible in the recorded WebGL API surface. Therefore no new input can be turned
into new state by this recorder. The prototype replay accepted a new pointer input and the
output did not change — explicitly not Verified.

## Acceptance criteria review

1. Baseline documented — yes (`BASELINE-AUDIT.md`).
2. Mechanisms distinguished — yes (`STATE-CHANGE-TAXONOMY.md`).
3. light-follow investigated with A-J interventions — yes.
4. Time vs input separated — yes (paired controls, MAD 0 / 0.243).
5. Recovery architectures evaluated against evidence — yes.
6. Prototype tested with held-out input — yes (no change observed).
7. Stateful replay not misrepresented — yes.
8. Negative controls included — yes.
9. Performance/failure boundaries documented — yes.
10. Evidence-backed next step — `NEXT-PHASE-RECOMMENDATION.md`.

**Final decision:** do not add a production StateChangeRecovery strategy in this phase.
The smallest useful next step is additional recording of GPU-copy and input→state channels,
not another replay variant.
