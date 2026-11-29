# WP-PB-06 — Pointer Replay Prototype

Isolated build: `site-inspect/pointer/build_pointer_replay.js` with
`pointer-models.json`. No production engine or Generic Recorder was modified.

## Mechanism

1. Load the original WebGL command log (setup + recorded frames) into a standalone page.
2. Keep the recorded frame loop unchanged — time animation continues.
3. Attach a `pointermove` listener to the replay canvas; compute normalized `fx/fy` from
   its bounding rect.
4. For each discovered uniform identity (location id + program context), compute a target
   value by piecewise interpolation over the intervention points.
5. In the replay dispatcher, only when the logged method/location matches a discovered
   identity, replace the recorded value with the smoothed current value.
6. All other uniforms, textures, geometry, draw calls and frame ordering are untouched.
7. An embedded static screenshot (`#fallback`) is shown if WebGL2 is unavailable or a
   frame throws; production integration would retain its existing static fallback.

## Tests (evidence: `evidence/replay-evidence.json`)

| Case | New pointer input | Image changed | Time animation continued | Offline requests | JS errors |
|---|---|---|---|---|---|
| `replay-glass-pointer.html` | held-out (0.6,0.6) then (0.2,0.75) | yes (3 distinct hashes) | yes (187 frames, hashes differ with pointer still) | 0 | 0 |
| `replay-depth-pointer.html` | same | yes | yes (79 frames) | 0 | 0 |
| star-burst negative control | (0.6,0.6) → (0.7,0.3) | yes — but only time animation | n/a | no override state exists | 0 |

State check at held-out (0.6,0.6): glass target `[0.202, -0.162]`, depth target
`[0.397, -0.171, 1.2]` — matching the independently observed live uniform values
`[0.1975, -0.1975]` and `[0.3874, -0.1758, 1.2]` from `heldout-observations.json`.

## Non-goals respected

- No recorded mouse path is replayed as interaction; only new pointer events change values.
- `uTime` and other time uniforms were not overridden.
- `uLight.z` constant and all undiscovered uniforms were not overridden.
- No recipe names, paths or URLs were used to decide which uniform to override — the
  model file was derived from interventions and keyed by program/location.
- No State-change Recording, texture switching or material replacement was attempted.

## Known prototype limitation

Replay setup emits GL warning 1280 (`EXT_texture_filter_anisotropic` not enabled) from a
recorded `texParameteri`; rendering still works, so the prototype records but does not
abort on this benign setup error. A production integration would need to decide how to
treat such non-fatal GL errors explicitly.
