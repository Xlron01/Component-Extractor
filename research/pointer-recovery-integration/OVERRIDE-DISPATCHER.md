# WP-PRI-05 — Override Dispatcher

Implemented inside the existing replay script builder (`content/extractor.js`,
`buildGenericReplayScript`) with optional `OVERRIDES` supplied from
`window.__suidPointerModel`. Generic Recorder itself was not rewritten.

## Identity of an override

Each override carries `program`, `loc`, `method`, `name` (metadata only) and per-component
points. Dispatch checks `e.m === ps.method && e.a[0].__obj === ps.loc` **before** mapping
ids to real GL objects. Therefore:

- uniforms with the same name in another program are not affected;
- uniforms with different locations in the same program are not affected;
- non-pointer uniforms (including `uTime`, `uLight.z`, colors) are never touched.

## Original value and restoration

On the first matching setter, `ps.original = a.slice(1)` is captured. `pointerleave` and
`pointercancel` set `target = original`, so the recorded value is restored when the
pointer exits or interaction stops. Smoothing uses the same 0.18 factor as the research
prototype; `window.__suidPointerState` and a DOM node `__suid_replay_state__` expose the
current state for validation (the DOM node is required because content scripts run in an
isolated world and cannot read page-world globals directly).

## Failure behaviour

- WebGL2 unavailable → `fail()` reveals the embedded static fallback.
- Frame throws / non-benign GL error → same fallback.
- GL 1280 (unsupported anisotropic `texParameteri` in some browsers) is recorded as
  `window.__suidReplaySetupError` but does **not** destroy the replay; this was proven in
  real Chrome where the error previously hid the canvas.
- Model absent / calibration not verified → no overrides injected; ordinary generic
  replay continues unchanged.

## Coexistence evidence

Chrome artifact after new pointer input: 194 replay frames, `imageChanged=true`,
`motion=Verified`, `interaction=Verified`. Time animation continued while the pointer was
stationary in harness runs.
