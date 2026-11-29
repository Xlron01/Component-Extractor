# WP-SCR-03 — Target Selection and Evidence

Targets: `light-follow` (primary), `liquid-swap` (suspected FBO/texture state),
`star-burst` (time-only control), `staggered-text` (static control).
Raw evidence: `evidence/runs/*.json`, `evidence/lightfollow-*.json`.

## Instrumented fields

`state-change/instrument.js` logged, per call: method, serialized args (object ids, typed-array
length/hash/head), timestamp, frame index, draw index, current program; plus pointer events
with client/page coordinates, canvas rects, DPR, scroll and frame index.

## light-follow (primary)

- Canvas 1440×900 WebGL2. 100,642 calls in the main run, 96 pointer events, 0 instrument errors.
- Program family: 9 programs, 18 shaders. Uniforms include `uVelocity`, `uPressure`,
  `uCurl`, `uDivergence`, `uSource`, `uDye`, `uDt`, `uDissipation`.
- **Texture uploads**: only 8 `texImage2D` calls (initial allocation). **Zero**
  `texSubImage2D`, `bufferSubData`, `texImage2D` after init across all phases.
- `uVelocity` is set 3,206 times as `uniform1i` with values only `{0,1}` — a sampler
  unit toggled by FBO ping-pong, not pointer data.
- FBO binds: 5,962; `drawArrays`: 5,954; `viewport`: 5,954 — a multi-pass simulation
  whose state lives entirely on GPU render targets.
- No scalar uniform correlated with pointer X/Y above ~0.02 (strongest `uDt`: cx=-0.003,
  cy=-0.016). No `uniform*fv` calls were observed.

## Important correction to earlier research

`research/pointer-recovery/` described `uVelocity` as "pointer-driven texture simulation".
The runtime evidence here does **not** support that: `uVelocity` is a ping-pong sampler,
no texture content is uploaded from JS after initialization, and no uniform carries pointer
coordinates. The effect's on-screen light follows the pointer, but the mechanism is not
visible in the captured WebGL state APIs.

## Other targets

| Target | Evidence | Classification |
|---|---|---|
| liquid-swap | 1,060 calls, 47-54 draws per phase, 0 per-frame texture/buffer uploads in this window; FBO objects exist in the production log but were bound during setup | texture/state candidate not confirmed as dynamic |
| star-burst | 947 calls, `uTime` increases monotonically, no pointer-linked call | time-only negative control |
| staggered-text | no canvas | static control |

## Paired visual evidence (light-follow)

Two fresh pages with identical scripted timing:
- same pointer path → screenshot mean absolute difference **0** (deterministic under identical conditions);
- different pointer path → MAD **0.243**.
So pointer affects the live page, but the captured WebGL call stream contains no pointer
parameter to recover. This is the central unresolved gap.
