# WP-NWS-05 — Final Report

No production code was modified. Evidence: layer inventory, 3 sets of controlled trials
(visible / canvas hidden / banner hidden), region-wise MAD values and diff maps in
`evidence/`.

## Decision

**REJECT** — the non-WebGL hypothesis is falsified for `light-follow`.

There is no pointer-path-dependent visual difference in the canvas region. The only measured
whole-page difference came from the top promotional banner, which changes with time and was
removed by hiding that single element. With the banner hidden, all comparisons were pixel
identical (MAD 0 everywhere), whether the canvas was visible or hidden.

## Consequences

- The earlier claim from the State-change Recovery study that "pointer paths causally affect
  the rendered output" of `light-follow` was a **confound**: it measured whole-page
  screenshots containing a dynamic top banner, not WebGL or DOM response to pointer input.
- The WebGL instrumentation result (no input→state channel) is now corroborated visually:
  there is no input-dependent visual effect to recover.
- The `light-follow` State-change Recovery investigation is **closed**. No hidden mechanism
  should be pursued without a new independent hypothesis.

## Acceptance criteria

1. Canvas and layers documented — yes (`LAYER-INVENTORY.md`).
2. Controlled pointer comparisons reproducible — yes (identical paths → MAD 0).
3. Inside/outside canvas measured separately — yes (canvas region MAD 0; topbar only).
4. Canvas hidden with layout preserved — yes (`visibility:hidden`, no reload/resize).
5. Cursor and timing artifacts excluded — yes (cursor hidden, stationary controls).
6. Identified CSS/DOM cause validated by intervention — yes (banner hide → MAD 0).
7. Explicit decision — REJECT.

## Reproduction

```
cd site-inspect/non-webgl
node inventory.js
node visual_compare.js
node make_hidden.js && node canvas_hidden.js
node make_attribute.js && node attribute_topbar.js
```
Raw screenshots and amplified diff maps are in `evidence/`.
