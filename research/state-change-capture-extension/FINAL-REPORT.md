# WP-SCE-07 — Final Report

No production code was modified. Artifacts: 9 research documents and raw evidence in
`evidence/runs/`. Baseline HEAD `720d179`.

## Decision

**REJECT** — the targeted WebGL instrumentation approach cannot reliably expose the
input→state mechanism in `light-follow`.

This is not "NOT PROVEN" due to insufficient trials: 30 light-follow trials and 36 control
trials with every relevant copy/upload/uniform/binding hook produced **zero** occurrences
of the channels that could carry pointer-derived state, and identical object/argument sets
in the channels that did occur. Expanding the WebGL hook set further would not test a new
hypothesis; it would be unbounded instrumentation.

## What was established

1. Production recorder coverage audited from code and confirmed empirically: `copyTex*`,
   blit, readPixels and several other GPU-copy APIs were not hooked; `uniform*fv` was already
   fully hooked with base64 typed data.
2. Isolated instrument added the missing hooks with context/program/object/frame/sequence/
   input metadata and bounded typed-data hashes; verified by direct probe.
3. Unified pointer/GPU timeline built; temporal adjacency was separated from dependence by
   comparing identical calls at different pointer coordinates.
4. A-J plus additional conditions repeated with up to 3 trials; same-endpoint-different-path
   and repeated-position-after-state cases included.
5. Negative controls confirmed time-driven WebGL activity is not misclassified as pointer
   dependent.
6. Visual evidence still shows pointer paths change the rendered output, but the causal chain
   is unobservable at the WebGL API boundary.

## Scope compliance

- No production strategy, no Generic Recorder change, no PointerResponseRecovery change.
- No shader decompilation, no generalized WebGL reconstruction, no interactive claim.
- No additional hooks beyond the stated hypotheses.

## Reproduction

```
cd site-inspect/capture-extension
node coverage_probe.js                 # production hook coverage
node hook_probe.js                     # targeted hook verification
node expanded.js light-follow          # 30 trials A-J + X conditions
node expanded.js star-burst mosaic-waves liquid-swap staggered-text
node timeline.js                       # unified timeline sample
```
Raw trial JSON and the timeline sample are in `research/state-change-capture-extension/evidence/runs/`.

## Closing statement

The missing channel, if it exists, is not a WebGL state mutation observable through
`texImage/texSub`, GPU copies, blits, uniform arrays, texture/FBO bindings, program switches
or buffer updates. The next experiment must test a different, falsifiable surface rather
than add more WebGL hooks.
