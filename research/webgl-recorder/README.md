# WebGL Generalization — Feasibility Phase

Isolated prototype (not wired into the extension engine). It records a live WebGL2
command stream at `document_start`, then builds a standalone HTML that replays the
recorded calls. No component name, path, or recipe is used by the recorder.

## What was built

| File | Role |
|---|---|
| `recorder.js` | Hooks WebGL/WebGL2 prototypes before page load; logs shader/program/buffer/texture/framebuffer creation, uniform/attribute/state calls, draw calls, per-call timestamps and pointer events. |
| `build_replay.js` | Splits the log into setup + frames, inlines image assets as data URIs, emits a dependency-free replay page. |
| `test_replay.js` / `offline_test.js` | Verify animation by comparing screenshots; `offline_test` aborts every non-`file:` request. |
| `analyze_mouse.js` | Looks for uniforms correlated with pointer coordinates. |
| `inspect_log.js` | Small log viewer. |

## Results (all replayed offline, no network requests, no JS errors)

| Component | Used during dev? | Log | Replay HTML | Frames | Animated offline |
|---|---|---:|---:|---:|---|
| `star-burst` | yes (development case) | 38 KB | 41 KB | 34 | yes |
| `liquid-swap` | **no** | 29 KB | 851 KB (2 embedded photos) | 55 | yes |
| `glass-reveal` | **no** | 48 KB | 332 KB (1 embedded photo) | 19 | yes |
| `grain-wave` | **no** | 24 KB | 26 KB | 14 | yes |

Depth Image remains the reference case for the existing recipe-based live replay;
it was not replaced or broken by this work.

## What was recorded and replayed

- Shader programs: `createShader`, `shaderSource`, `compileShader`, `attachShader`,
  `linkProgram`, `useProgram`, uniform locations.
- Buffers/geometry: `createBuffer`, `bufferData` (typed arrays serialised as base64),
  `bindBuffer`, VAOs, `vertexAttribPointer`, enabled attributes.
- Textures: `createTexture`, `texImage2D`/`texSubImage2D`, mipmaps, sampler state,
  image sources converted to embedded data URIs at build time.
- Uniforms: scalar/vector/matrix setters, recorded per frame.
- Framebuffers and render targets: `createFramebuffer`, `framebufferTexture2D`,
  `bindFramebuffer`, `viewport`.
- Render state: blending, depth/cull/stencil, clear colour/masks.
- Draw calls and their exact order, plus per-frame uniform evolution.

## What could NOT be recovered

- **Pointer interactivity.** In the three tested effects every time-varying uniform
  correlated with elapsed time, not with mouse coordinates (the recorder moved the
  pointer during capture). Replay reproduces the recorded animation, not a live
  response to new input. Depth Image still needs its hand-built recipe for the
  cursor-following light.
- **Runtime scene logic.** JS that creates new objects, swaps textures, changes
  materials, or reacts to props after capture is outside a fixed command log.
- **Streamed inputs** (video, live camera, continuously fetched images) and GPU
  features whose rendering depends on extensions not enabled in the replay context.
- **DOM/CSS-driven components** are unaffected by this recorder (existing paths stay).
- WebGL1-only contexts were not validated; the prototype targets WebGL2.

## Generality verdict

The recorder is genuinely generic for **animation replay**: it succeeded on four
visual patterns (procedural particles, two textured image effects, a gradient/noise
shader) without knowing their names. It is **not** yet a complete component
recovery system: interaction and post-capture behaviour are missing.

Recommendation: adopt a **hybrid architecture**. Keep the existing DOM/CSS, iframe,
canvas-2D, static-WebGL, image/clip-path and Depth Image paths. Add the recorder as
an automatic fallback for unrecognised WebGL effects, and keep hand-built recipes
where interaction matters. A general solution would additionally need pointer-uniform
inference (multi-position probing), asset capture at record time, and a state-change
recorder rather than a flat draw log.

## Cost

- Recording: ~170–630 GL calls per effect (~24–48 KB of JSON).
- Replay: 26 KB without images; 330–850 KB when photos are embedded.
- Runtime: one RAF loop replaying 14–55 recorded frames; no external requests.
