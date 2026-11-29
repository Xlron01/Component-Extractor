# WP-SCR-05 — Recovery Architecture Comparison

## Approach A — State-change Recording and Replay

Record every state mutation (texture upload, FBO bind, buffer update, uniform set, draw)
and replay in original order on top of the existing command log.

- Generality: high for anything expressible through captured WebGL calls.
- Determinism: high when all state is captured; the artifact replays the same trajectory.
- Storage: proportional to per-frame uploads. For light-follow, 2.35 MB / 32,563 calls for a
  short recording; no per-frame pixel uploads, so most cost is program/state calls.
- Runtime: replay of ~14k frame entries; 10.3 MB JS heap in prototype.
- Offline: yes if textures are embedded.
- Input responsiveness: **none** by construction — a new input cannot alter recorded bytes.
- Complexity: low to moderate (reuses existing replay builder).
- Failure recovery: static fallback stays available.
- Honest label: **Recorded Stateful Replay**.

## Approach B — State-transition Reconstruction

Infer the transition function that produces new texture/buffer content from new input and
replay the remaining passes with recomputed state.

- Generality: limited to effects whose state transition is observable through recorded data
  (e.g., pointer coordinates uploaded as texSubImage2D bytes). Not applicable when state is
  computed entirely by GPU passes from an unobserved JS input.
- Determinism: only if the transition is fully observable and repeatable.
- Storage: model parameters, not full trajectories (potentially small).
- Runtime: extra per-frame computation to produce new state texture/buffer content.
- Offline: yes.
- Input responsiveness: possible in principle; **not demonstrated** for light-follow.
- Complexity: high; equivalent to reconstructing simulation logic from black-box traces.
- Failure recovery: must fall back to A or static image when the model is ambiguous.

## Evidence-based choice

For the investigated targets:

| Effect | Approach A | Approach B |
|---|---|---|
| light-follow | technically constructible but prototype did not reproduce visible motion; stateful replay only | unsupported — no observable input→state mapping |
| liquid-swap | plausible recorded replay | not proven |
| star-burst | already handled by existing generic replay | not applicable (time-only) |
| depth-image / glass-reveal | covered by existing recipe / PointerResponseRecovery | already handled for numeric uniforms |

Conclusion: Approach A is the only defensible generic mechanism here, and it must be
labelled stateful replay. Approach B needs a new observable input-to-state channel; without
it, no interactive recovery should be claimed.

## Required new recording for a future Approach B

- All `copyTex*` and `blitFramebuffer` calls (currently invisible).
- Full per-frame texture contents for simulation state, with identity and frame index.
- JS-side event handler effects that produce GPU state (e.g., uploads triggered by pointer).
- Semantic tagging of ping-pong textures (state vs source) derived from FBO read/write
  patterns, not from effect names.
