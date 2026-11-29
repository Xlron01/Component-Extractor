# WP-PB-02 — Pointer Input Instrumentation (prototype only)

File: `site-inspect/pointer/instrument.js`. No production recorder was modified.

## Recorded pointer fields

For `pointermove`, `pointerdown`, `pointerup`, `pointerenter`, `pointerleave`,
`pointercancel` (capture phase on `document`):

`clientX/clientY`, `pageX/pageY`, `performance.now()`, `target.tagName`,
`devicePixelRatio`, `innerWidth/innerHeight`, `scrollX/scrollY`,
`drawIndex` at event time, and a snapshot of **all** canvas rects
(`canvasId, x, y, w, h`).

Custom `phase` markers were pushed into the same event stream to segment experiments.
Keyboard, wheel and other inputs were intentionally not instrumented.

## Spatial relation to the correct canvas

- Spatial mapping is `fx = (clientX - rect.x) / rect.width`,
  `fy = (clientY - rect.y) / rect.height`, clamped to [0,1].
- Events are captured on `document`, so the target may be a parent, overlay or `document`
  itself; the canvas relation is computed geometrically, not from `event.target`.
- Multiple canvases: every canvas rect is logged per event. In the tested effects only
  one full-size canvas existed; disambiguation for multiple rendering canvases remains
  unresolved and is recorded as a limitation.
- Nested DOM elements and CSS transforms: canvas rect is read from `getBoundingClientRect`
  at event time, so CSS transforms of ancestors are implicitly included; non-uniform
  transforms/rotations were not tested.
- Resize/DPR: width/height attributes, CSS rect and DPR are logged at every event.
  Tests used fixed 1440×900, DPR 1. DPR changes were not exercised.

## Uniform instrumentation (co-recorded)

- `createProgram` → program id; `useProgram` → current program id.
- `getUniformLocation` → `{id, program, name}`.
- Uniform setters → `{method, loc, program, values, timestamp, drawIndex}`.
- Draw calls → monotonic `drawIndex` + timestamp.

This lets an analysis join a value to a uniform name, program, frame window and draw
index. The production recorder cannot do this per setter entry (see
`CURRENT-CAPABILITIES.md`).

## Privacy

No real-user inputs were captured. All events came from synthetic Playwright mouse moves
during the controlled experiments. The instrument is never injected by the extension.
