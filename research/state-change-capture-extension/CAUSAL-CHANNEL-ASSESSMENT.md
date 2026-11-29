# WP-SCE-06 — Causal Channel Assessment

Classification per candidate channel after 30 light-follow trials + 36 control trials.

| Channel | Directly observed | Input-dependent (reproducible) | Classification | Evidence |
|---|---|---|---|---|
| `copyTexImage2D` / `copyTexSubImage2D` | no (0) | no | **Not observable** | expanded experiments |
| `blitFramebuffer` | no (0) | no | **Not observable** | expanded experiments |
| `readPixels` | no (0) | no | **Not observable** | expanded experiments |
| `texSubImage3D` / copy variants / framebufferTextureLayer | no (0) | no | **Not applicable** for this effect | expanded experiments |
| `texImage2D` / `texSubImage2D` after init | no (0) | no | **Not observable** | expanded experiments |
| `uniform*fv` / matrix arrays | no (0) in light-follow; initialization only in controls | no | **Not observable** | expanded + negative controls |
| Scalar uniform values (`uTime`, `uDt`, `uDissipation`, …) | yes | no (corr ±0.02) | **Time-dependent only** | targeted correlation |
| Sampler value `uVelocity` | yes (0/1) | no | **Time-dependent only** (ping-pong) | timeline + value sets |
| Texture binding / active unit | yes | no — identical id sets across all paths | **Time-dependent only** | A/B/C/X7/X7b comparison |
| Framebuffer binding / attachment | yes | no — identical id sets | **Time-dependent only** | same |
| Program switching | yes | no — identical program set | **Time-dependent only** | same |
| Buffer updates after init | no | no | **Not observable** | expanded experiments |
| Visual output vs pointer path | yes (MAD 0 different path, 0 identical path) | yes at visual layer | **Correlated but mechanism unproven** | paired screenshots |

## Where the causal chain becomes unobservable

```
pointer event  ──▶  [hidden JS/compositing state]  ──▶  rendered pixels
                         ▲
                         └── NOT visible in any captured WebGL call,
                             texture upload, GPU copy, uniform,
                             binding or program choice
```

The first observable WebGL calls after a pointer event are the same simulation pass calls
that occur without pointer movement. No argument or object identity changes with pointer
position. We therefore cannot establish:

`Input Event → Observed State Mutation → Draw/Render Effect`.

The last proven link is `pointer path → visual difference`; the intermediate state mutation
is outside the instrumentation boundary.

## Causality vs correlation

- Pointer events and GPU calls are temporally adjacent (`input` field), but that is not
  evidence of dependence.
- Repeated identical paths give identical output (MAD 0), so behaviour is deterministic
  under controlled timing, not random.
- Same endpoint via different paths (X7 vs X7b) produces no difference in any captured GPU
  channel, ruling out a path/history signal in those channels.
