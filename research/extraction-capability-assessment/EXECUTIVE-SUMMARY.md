# Executive Summary — Extraction Capability Assessment

Baseline HEAD `01ee1b8`, clean tree. Research only; no production file changed.
This assessment reuses prior raw evidence and adds one isolated gap probe
(`evidence/css-shadow-gap.json`) for CSS keyframes and Shadow DOM.

## Final verdict: **ACCEPT PARTIAL**

The product has a coherent, evidence-backed extraction pipeline with honest capability
statuses. It reliably extracts and rebuilds structure/assets offline, replays recorded WebGL
motion, and recovers interaction only for verified numeric-uniform cases. It does **not**
support general state/simulation recovery, CSS animation rebuilding, or WebGL inside iframe
replay. Those are bounded gaps, not hidden failures.

## What is proven in real Chrome

- **Static extraction**: DOM/CSS, images, clip-path, iframe documents, static canvas/WebGL frames.
- **Animated replay**: Generic WebGL recorder (star-burst, liquid-swap, grain-wave,
  silk-waves, mosaic-waves) with frame counters and time animation continuing.
- **Input responsive**: Depth Image recipe (cursor-following light), and glass-reveal with
  calibrated PointerResponseRecovery (new pointer position changed the artifact offline).
- **Evidence only**: CDP adapter captures network/WebSocket/service-worker/frame/console/script
  metadata without changing extraction decisions.

## What is explicitly not supported

- State-change / texture-feedback simulation recovery (`light-follow` investigation closed:
  the apparent pointer effect was a top-banner timing confound).
- WebGL replay inside iframe (`FrameContextBypass`; static frame only).
- CSS `@keyframes` and Shadow DOM content (new gap probe: both absent from the output).
- WebGL1, cross-origin iframe internals, scroll-driven effects, general JS-state-driven effects.

## Classification rule applied

`Animated Replay` is never called interactive. `Observability Only` never implies recovery.
`Unknown` is preserved where no evidence exists (Shadow DOM, scroll effects, WebGL1).

## Next step recommendation

See `PRIORITIZED-ROADMAP.md`: CSS animation harvesting first, then iframe/WebGL bridge, then
Shadow DOM detection — using existing engines, not new ones.
