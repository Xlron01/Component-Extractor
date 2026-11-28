# WP-EI-02 — Component Detection & Classification

Goal: classify **before** extraction using observable evidence, never element names or
URL paths as the primary signal. This document is a design; no production code changed.

## Three-valued classification

| Value | Meaning | Requirement |
|---|---|---|
| **Detected** | Technology is proven by a direct, inspectable signal | e.g. an existing WebGL2 context, a same-origin `contentDocument`, an `<svg>` node in the namespace |
| **Suspected** | Indirect indicators only | e.g. `data-engine="three.js"`, `--tw-` variables, module scripts, canvas with no readable context |
| **Unknown** | Insufficient or contradictory evidence | report Unknown, do not fill the gap with a guess |

Each classification carries `evidence[]` (signal id + value) and `confidence`
(`high` for Detected, `medium` for Suspected, `low` for Unknown). A component can have
more than one classification; they are recorded as a set, not a single label.

## Taxonomy

| Class | Detected when | Suspected when | Notes / current support |
|---|---|---|---|
| HTML / DOM | element is in the HTML namespace with cloned children | — | Always present for Mode B; baseline engine exists |
| CSS animations | computed `animationName != none` or `transitionDuration > 0`, keyframes found in same-origin stylesheet | inline `style` with transform/opacity and no `@keyframes` access | `@keyframes` are **not** currently harvested (`extractor.js:9-58,826-925`) → Unknown |
| SVG | `el.namespaceURI === http://www.w3.org/2000/svg` | `<svg>` string in outerHTML | No SVG-specific engine; DOM clone only → Unknown |
| Canvas 2D | hook observed `getContext('2d')` returning a 2D context, or canvas has 2D-only attributes | plain `<canvas>` with no observable context | Only static compositor frame exists (`extractor.js:743-825`) → Partially supported |
| WebGL1 | hook observed a `WebGLRenderingContext` context and no WebGL2 context | recorder log contains `createShader` but context version unknown | Prototype hooks both prototypes (`webgl-recorder.js:45-77`) but replay requests WebGL2 (`extractor.js:601`) → Not tested |
| WebGL2 | hook observed `WebGL2RenderingContext`, or `#version 300 es` shader in recorder log | `data-engine` vendor attribute, Three.js marker in extracted HTML | Live recipe + generic replay + static freeze exist |
| Iframe | `el.tagName === 'IFRAME'`; `win.self !== win.top`; `srcdoc` attribute present | nested document-like shadow tree | Same-origin and srcdoc paths exist (`inspector.js:142-182`); cross-origin refused |
| Mixed rendering | two or more of the above inside one subtree | one strong + one weak signal | Decision must be per-region, not one label for the whole component |
| External runtime | module scripts, vendor attributes, `performance` entries for CDN/vendors | `__NEXT_DATA__`, framework markers | Extracted output currently keeps CDN scripts (`extractor.js:213,286`) |

## Detection signals (proposed, ordered by strength)

1. **Runtime instrumentation (strong)** — `webgl-recorder.js` already observes
   `createShader`, `texImage2D`, `drawElements`, etc. (lines 45-77). Proposed addition (not
   implemented): record `getContext` calls with the returned context type and associate
   GL objects with the owning `<canvas>`. This converts "Suspected WebGL" into "Detected
   WebGL2" and distinguishes multiple canvases.
2. **DOM namespace / tag** — `IFRAME`, `CANVAS`, `SVG` — strong for structure, weak for
   the technology that actually paints.
3. **Computed style** — `animationName`, `transitionDuration`, `clipPath`, `zIndex < 0`,
   `getContext` side effects; used today by Spline detection (`extractor.js:304-323`).
4. **Resource graph** — `performance.getEntriesByType('resource')` is already used to
   find the Depth Image source (`extractor.js:522-526`) and to embed images. It can also
   reveal external libraries.
5. **Vendor/library markers** — `data-us-project` (`extractor.js:225`), `--tw-`
   (`extractor.js:203`), `data-engine` observed in extracted canvas markup. Treated as
   **Suspected**, never as sole proof.
6. **URL / pathname** — used only by the legacy Depth Image recipe
   (`extractor.js:513-517`). Must be demoted to a tie-breaker for recipes, not a
   technology classifier.

## Hard cases requiring further investigation

| Case | Why it is hard | Current behaviour |
|---|---|---|
| Canvas inside iframe | Click routes to Mode A (`extractor.js:1238-1243`); the generic recorder is never consulted | Static canvas freeze (`extractor.js:957-984`) |
| WebGL inside iframe | Same as above; recorder log may exist but is not read in Mode A | Static only — proven by blind test `chroma-current` |
| Multiple canvases in one component | Processors walk originals/clones in parallel by index (`extractor.js:542-548,687-691`); recipe/generic may apply to some and freeze others | Partial; no per-canvas strategy record |
| DOM image + canvas overlay | `resolveIntentTarget` climbs to parent for clip-path overlays (`extractor.js:1212-1222`) | Comparison slider works; general mixed case Unknown |
| CSS + WebGL together | Style flattening copies animation/transition but drops keyframes; replay ignores CSS timing | Visual only; Motion status must be split per layer |
| Effect whose visible result cannot be attributed | e.g. CSS filter over a WebGL canvas | Unknown; validator must compare the composited frame, not assume a single engine |
| Cross-origin iframe | `contentDocument` throws; no permission model | Warned and abandoned (`inspector.js:179-181`) |
| WebGL1 / WebGL2 ambiguity | Context type is not recorded today | Unknown |

## Proposed `Classification` shape (design only)

```json
{
  "componentId": "c-001",
  "technologies": [
    { "name": "WebGL2", "state": "Detected", "confidence": "high",
      "evidence": ["recorder:createProgram", "shader:#version 300 es"] },
    { "name": "CSS", "state": "Suspected", "confidence": "medium",
      "evidence": ["computed:animationName"] }
  ],
  "context": { "frame": "same-origin|srcdoc|none", "nestedCanvases": 1 },
  "unknowns": ["which canvas paints the visible result"]
}
```
