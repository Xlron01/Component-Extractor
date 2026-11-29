# WP-SCE-07 — Next-step Decision (not started)

## Recommended next experiment (single falsifiable hypothesis)

**Hypothesis H1:** the pointer-dependent visual change in `light-follow` is produced outside
the WebGL canvas state — e.g. by a compositing/CSS layer or a non-WebGL overlay — so it is
invisible to WebGL hooks while still changing the composited screenshot.

**Falsifiable test:** on the live page, take screenshots under two pointer paths with
(a) the WebGL canvas visible and (b) the WebGL canvas hidden via `display:none` (or with its
rendering stopped), at matched elapsed times.

- If the pointer-path difference **disappears** when the canvas is hidden → H1 is false and
  the mechanism is inside WebGL but still unobservable through current hooks (stop; requires
  a different class of instrumentation, not more hooks).
- If the difference **persists** → H1 is supported; the next research phase should instrument
  the non-WebGL surface (CSS/compositing/2D canvas), with its own detection and validation.

## Why this and not more WebGL hooks

All plausible WebGL state channels were instrumented and occurred either zero times or with
pointer-independent arguments. Adding further WebGL hooks has no stated hypothesis to test
and is explicitly out of scope.

## Not authorized in this step

No production changes, no new recovery strategy, no interaction claim, no shader
decompilation, no WebGL1/cross-origin extension, no PointerResponseRecovery change.

## Stop condition for H1

The test is decisive with 3 repeated trials per condition; if results are inconclusive,
record `Unknown` and stop rather than expanding instrumentation indefinitely.
