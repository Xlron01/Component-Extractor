# FINAL IMPROVEMENT 1 — CSS Animation & Open Shadow DOM Extraction

## Scope
Bounded change inside the existing standalone DOM/CSS extraction pipeline. No new engine, no CDP expansion, no WebGL iframe bridge, no state-driven recovery.

## Exact production changes
- `content/extractor.js`
  - `STYLE_PROPS`: added animation longhands (`animation-name`, `-duration`, `-delay`, `-timing-function`, `-iteration-count`, `-direction`, `-fill-mode`, `-play-state`, `-composition`) alongside the existing `animation` shorthand.
  - Added `inlineComputedStyle()`; `StyleFlatteningProcessor.inlineStylesForTree()` now uses it.
  - Added `cloneComposedTree()` used by `extractStandaloneElement()` in place of `element.cloneNode(true)`: recursively clones light DOM plus accessible **open** shadow roots, flattens computed styles inside them, and emits declarative `<template shadowrootmode="open">` in the final HTML via a serialized marker (avoids template emptying on browser upgrade).
  - Scripts containing `attachShadow()` are neutralized in the clone (`type="text/plain"`) so re-execution cannot replace the reconstructed shadow DOM.
  - Added `collectAnimationNames()`, `animationNamesFromMarkup()`, `composedElementsOf()`, `collectStylesheets()` and `harvestKeyframes()`. Only referenced `@keyframes` / `@-webkit-keyframes` are copied; stylesheet rules matching subtree elements are scanned so names declared only in CSS classes are detected. Keyframes are also copied into each shadow root because document-level keyframes are not visible inside a shadow tree.
  - `styleBlock` now includes `context.animationCSS`.
  - Final serialization rewrites shadow markers in repeated passes so nested templates revealed by an outer template are also emitted (fix commit `2f1b28f`).
  - Raw result returns `cssInfo: { animation, shadow, limitations }`.
- `content/intelligence.js`: `evidence.cssInfo` and `knownLimitations` concatenation from `raw.cssInfo.limitations`.
- `content/intelligence-core.js`: removed the stale static limitation “CSS keyframes not verified (not harvested by current engine)”; failures are now reported from `cssInfo.limitations`.

## Compatibility
`{ html, css, mode }` shape, strategy priority, WebGL / Pointer Recovery / iframe behavior and 13-case regression are unchanged. `css` remains empty; new CSS is embedded in `html`.

## Explicit limitations
Closed shadow roots, inaccessible stylesheets, missing keyframes, adopted stylesheets, shadow depth/node caps, and shadow pseudo-element CSS are reported in `knownLimitations` rather than silently omitted.
