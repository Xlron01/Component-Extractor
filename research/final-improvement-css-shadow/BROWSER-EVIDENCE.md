# Browser Evidence — Final Verification

## Serialized output (not just intermediate DOM)
Artifacts were saved and then re-opened with all non-`data:`/`file:` network blocked:
- `site-inspect/final-css-shadow/runs/animation-extracted.html`
- `site-inspect/final-css-shadow/runs/shadow-extracted.html`
- `site-inspect/final-css-shadow/runs/combined-extracted.html`
- `site-inspect/final-css-shadow/runs/nested-extracted.html`
- `site-inspect/final-css-shadow/runs/slot-extracted.html`
- `site-inspect/final-css-shadow/runs/negative-extracted.html`
- `site-inspect/final-css-shadow/runs/extension-css-shadow.html`

Screenshots: `runs/*.png`. Raw results: `runs/harness-results.json`, `runs/final-output-check.txt`, `runs/extension-css-shadow.json`.

## CSS animation evidence
From `final_output_check.js` on the final serialized artifact:
- `.box`: `getAnimations()` → one `running` animation; `animationName = pulse`; shorthand `1.2s ease-in 0.2s 3 pulse`.
- `.kid`: two `running` animations; `animationName = swing, slide`; shorthand `0.8s linear infinite swing, 1s infinite slide`.
- `@keyframes pulse`, `@-webkit-keyframes slide`, `@keyframes swing` present in the output `<style>`.
- Required CSS variable `--tone` preserved through inline custom properties.
- In the extension-path artifact, `animation-name:pop` and a `running` animation were observed inside an open shadow root.

## Shadow DOM evidence
- Host has a real `shadowRoot` after rendering the standalone HTML (`<template shadowrootmode="open">`).
- Scoped styles apply inside the root: `.inner` → `rgb(220, 20, 60)`, `font-weight:700`; `.in` in extension artifact → `rgb(200, 20, 40)`.
- Nested open roots: `nestedCount = 1` for `/shadow` and `/nested`; nested text recovered (`Deep text` / `L2`) and scoped rules preserved.
- Slots: `slot[name=title].assignedNodes()` returned `["Light title"]` in both isolated and extension artifacts.
- Closed root: `SECRET_CLOSED` not present in rendered body text; `missing-keyframes:noSuchKeyframe` recorded.
- No external requests were allowed in the render pages; request count `0`; JS error count `0`.

## Real extension evidence
`chrome_e2e.js`, `chrome_pointer_e2e.js` and `extension_css_shadow_check.js` launched Chrome with:
```
--disable-extensions-except=<component-extractor-dev>
--load-extension=<component-extractor-dev>
```
and drove the actual popup (`inspectBtn`, `calibrateBtn`) and service worker. They read popup DOM (`htmlCode`, `intelDiagnostics`) and exercised final result serialization plus `evidence.cssInfo`/`knownLimitations`. `orchestratorPresent:false` in the CSS/shadow extension check is only a main-world probe timing artifact; the extraction itself returned a complete result through the extension.
