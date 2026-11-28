# Detection Coverage — Implementation Phase 1

Detection is implemented in two parts: pure `classify(signals)` in
`content/intelligence-core.js` and the browser signal gatherer `gatherSignals()` in
`content/intelligence.js`.

## Signals actually used

| Signal | Direct evidence for | State produced |
|---|---|---|
| DOM element present | DOM | Detected |
| computed style snapshot / animationName / transitionDuration | CSS | Detected (keyframes remain Unknown) |
| SVG namespace nodes | SVG | Detected when count > 0 |
| `getContext` hook in recorder | Canvas 2D / WebGL1 / WebGL2 | Detected when observed |
| `#version 300 es` in recorded shader | WebGL2 | Detected |
| `data-engine` / vendor marker | WebGL | Suspected only |
| recorder log present with no context evidence | WebGL | Suspected |
| `win.self !== win.top`, accessible `contentDocument` | Iframe | Detected / frame context |
| two+ detected technologies | MixedRendering | Detected |
| no structural signal | Unknown | Unknown |

**Not used as a general rule:** element names, URL pathnames, recipe names. The legacy
Depth Image gate lives in `legacyRecipeHint()` and is passed to the planner only.

## Tested detection cases

| Case | Where tested | Result |
|---|---|---|
| DOM + CSS | comparison-slider, staggered-text | DOM/CSS Detected |
| Canvas with WebGL2 log | all armed WebGL cases | WebGL2 Detected, MixedRendering Detected |
| Canvas without context evidence | star-burst unarmed | Canvas2D Suspected, `Unknown: canvas drawing context not observed` |
| Canvas inside iframe | chroma-current | Iframe + MixedRendering Detected with frame context recorded |
| Multiple canvases / DOM over canvas | unit test | `multiCanvas=true`, `hasDomOverCanvas=true`, no name used |
| CSS + WebGL together | armed cases | CSS and WebGL2 both Detected; CSS keyframes Unknown |
| Insufficient signals | unit test `classify({})` | Unknown emitted, not guessed |

## Declared Unknown / not claimed

- **SVG dedicated engine** — no implementation; SVG nodes only travel via DOM clone.
- **CSS @keyframes recovery** — not harvested by the existing engine.
- **WebGL1** — recorder hooks the prototype but replay requests WebGL2; no test.
- **Cross-origin iframe contents** — deliberately inaccessible; `InaccessibleIframe`.
- **Which canvas paints the result in mixed components** — not resolved by detection;
  recorded as an unknown in the result.

## Coverage principle

A technology is `Detected` only when a direct signal exists in the supplied signals
object. Suspicion never upgrades a strategy to Live recovery: a suspected canvas with no
log gets `StaticCanvasRecovery` + `Requires Reload`, as proven by regression case 3.
