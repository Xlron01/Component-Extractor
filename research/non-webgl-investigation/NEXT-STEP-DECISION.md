# WP-NWS-05 — Next-step Decision

**Close the investigation.** The non-WebGL hypothesis is rejected and the earlier pointer
effect was a measurement confound (dynamic promo banner). No further hidden-mechanism search
for `light-follow` is authorized without a new independent hypothesis.

## What would justify reopening

Only a falsifiable hypothesis that predicts a measurable canvas-region difference, e.g.:

- "A specific documented prop of `light-follow` changes the WebGL output when toggled."
  Test by toggling that prop through the page UI and measuring the canvas region only.
- "A different effect has a verified pointer-driven texture channel."
  Test with the established WebGL instrumentation + held-out input protocol.

Neither is part of this phase.

## Standing constraints

No production changes, no WebGL hook expansion, no StateChangeRecovery strategy, no
interaction claim without a new-input test that isolates the canvas region.
