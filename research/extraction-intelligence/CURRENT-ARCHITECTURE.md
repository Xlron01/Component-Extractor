# WP-EI-01 — Current Architecture Audit

Baseline: commit `0581152` (`git rev-parse HEAD` = `05811526344e0b43fdf3f01cffea822f3e72d3e3`).
Working tree was clean before this research. All references below are to the code at
that commit, not to README claims.

## Execution cycle (actual)

1. **Detection / arming (optional)** — popup `Arm WebGL Capture`
   (`popup/main.js:109-130`) sends `armWebGLRecorder`; background unregisters/registers a
   `document_start`, MAIN-world content script and reloads the tab
   (`background.js:81-102`, `content/webgl-recorder.js:1-9,45,78-95`). Before arming there
   is **no** WebGL detection on the page.
2. **Inspector activation** — `Inspect Element` (`popup/main.js:83-107`) sends
   `injectAndToggle`; background injects `content/extractor.js` + `content/inspector.js`
   into **all frames** (`background.js:8-30`), then toggles the main frame only
   (`background.js:20-25`).
3. **User intent / target** — `getTargetElement` uses `elementsFromPoint`, skips empty
   transparent shields and extension overlays (`content/inspector.js:48-69`). Click routing
   (`inspector.js:130-188`): srcdoc iframe → temporary iframe and re-extract
   (`142-167`); same-origin iframe → re-extract from its body (`169-182`); otherwise the
   exact element (`184-187`). `resolveIntentTarget` (`extractor.js:1212-1222`) climbs one
   level for clip-path overlays with two images (comparison slider).
4. **Technology / context decision** — only two *mode* decisions exist:
   `isInsideFrame = ownerWin.self !== ownerWin.top` (`extractor.js:1231-1233`), and
   `resolveIntentTarget` above. There is **no** classifier for DOM / SVG / CSS / Canvas 2D /
   WebGL1 / WebGL2 before extraction.
5. **Engine selection** — implicit: `extractFullDocument` for frames
   (`extractor.js:932-1004,1238-1243`), else the fixed processor pipeline
   (`extractor.js:1025-1035`). No planner; processors self-select by testing their own
   preconditions.
6. **Execution** — sequential `await processor.process(context)` with per-processor
   try/catch that logs and continues (`extractor.js:1037-1043`).
7. **Output build** — computed-style flattening, CSS variables, @font-face, pseudo CSS,
   scripts, wrapper for iframe backgrounds (`extractor.js:1045-1124`).
8. **Validation** — none. `finishExtraction` stores raw `{html, mode}` and shows a toast
   (`inspector.js:121-127`); popup displays text (`popup/main.js:12-16,132-141`).
9. **Fallback** — internal per-processor fallbacks only: recipe image fetch failure →
   `return`, then CanvasFreeze (`extractor.js:537-540`); generic replay failure → static
   `<img>` revealed (`extractor.js:602,619-631`); capture failure → warn and keep DOM
   (`extractor.js:981-983`).
10. **Result** — `{ html, css: '', mode: 'standalone' | 'full-document' }`
    (`extractor.js:1000-1003,1124`). No status, confidence, evidence, or capability fields.

## Decision points that really exist

| # | Decision | Basis | Code | Limitation |
|---|---|---|---|---|
| D1 | Inspect on/off | user click | `popup/main.js:83-107` | none |
| D2 | Inject into all frames | fixed | `background.js:11-26` | cost on every tab, no WebGL gating |
| D3 | Target element | `elementsFromPoint` + empty-shield heuristic | `inspector.js:48-69` | no intent model; clip overlay special case in D4 |
| D4 | Target promotion | class contains `clip-path` / `absolute inset-0` and parent has ≥2 imgs | `extractor.js:1212-1222` | DOM-class heuristic; not a general component boundary model |
| D5 | Mode A vs B | `win.self !== win.top` | `extractor.js:1231-1243` | Mode A bypasses the whole processor pipeline: no recipe, no generic replay |
| D6 | srcdoc vs same-origin iframe | attribute / `contentDocument` access | `inspector.js:142-182` | cross-origin explicitly not recoverable (`179-181`) |
| D7 | Spline background | negative computed `z-index` iframe under logical wrapper | `extractor.js:293-340`, `findLogicalComponent:66-107` | uses DOM/CSS, not element name |
| D8 | Unicorn scene | `data-us-project` attribute | `extractor.js:219-291`, `1128-1180` | vendor attribute, not generic |
| D9 | Tailwind | `<script src*="tailwindcss">` or CSS containing `--tw-` | `extractor.js:183-217` | injects CDN script (external dependency) |
| D10 | Depth Image recipe | `pathname` matches `/depth-image` **or** element text contains it | `extractor.js:513-518` | only URL/name-based decision in production; must be treated as legacy exception |
| D11 | Generic replay | recording node exists, log non-empty, no recipe succeeded, canvas in tree | `extractor.js:643-649,687-733` | requires prior arm+reload; no WebGL2 capability probe beyond getContext |
| D12 | Static WebGL freeze | canvas with 2D size ≥2 and visible clip; skip replay-owned canvases | `extractor.js:743-825` | static by definition; no distinction between Canvas 2D and WebGL in this path |
| D13 | Image inlining | `img` in clone, remote `src` | `extractor.js:151-181` | skips data/blob; failures keep remote src |
| D14 | Style flattening | all elements in subtree, allowlist `STYLE_PROPS` | `extractor.js:9-58,826-925` | no validation of visual equivalence |

## Engines and dependencies

| Engine | Trigger | Produces | Recovers | Loses | Validation |
|---|---|---|---|---|---|
| DOM/CSS flattening | always in Mode B | inline styles + CSS vars + fonts | computed layout/style | JS behaviour | none |
| RelativePath | always | absolute src/href | asset URLs | — | none |
| ImageAsset | `<img>` present | data URIs | offline images | failures stay remote | none |
| Tailwind | D9 | CDN script tag | class styling online | offline dependency | none |
| Unicorn | D8 | inline scene JSON + vendor script | offline WebGL scene | script from CDN | none |
| Spline | D7 | cloned background iframe | negative-z 3D backdrop | live iframe runtime | none |
| Depth Image recipe | D10 | WebGL2 replay JS + embedded photo | cursor-following light | only this effect | none |
| Generic recorder replay | D11 | command-log replay + static fallback | recorded motion | new input, post-capture state | GL error check only |
| Canvas freeze | D12 | compositor PNG | one frame | motion/interaction | none |
| Full-document | D5 | cloned iframe document + frozen canvases + theme | static iframe view | scripts/runtime | none |
| Full-page download | popup button | `documentElement.outerHTML` | raw page source | everything runtime | none |

## Data-flow sketch

```
popup ──injectAndToggle──▶ background ──executeScript(allFrames)──▶ extractor.js + inspector.js
                                      └──armWebGLRecorder──▶ registerContentScripts(document_start, MAIN) ──reload──▶ webgl-recorder.js ──log in DOM node──▶ GenericRecorderProcessor
click ──▶ getTargetElement ──▶ resolveIntentTarget ──▶ [iframe?] Mode A : Mode B
Mode A ──▶ clone documentElement ──▶ freeze canvases ──▶ theme style ──▶ {html, mode}
Mode B ──▶ clone element ──▶ 9 processors ──▶ assemble HTML ──▶ {html, mode}
                                      └──▶ finishExtraction ──▶ storage + popup text
```

## Explicit gaps (evidence-based, not assumed)

- No detection layer: technology is inferred by each processor, not classified first.
- No strategy planner: ordering is hard-coded at `extractor.js:1025-1035`; Mode A skips it.
- No validator: "success" means the pipeline did not throw (`extractor.js:1037-1043`).
- No result model beyond `html`/`mode`.
- **Canvas 2D**: only static screenshot path exists; no dedicated 2D engine and no replay.
  Status: **Partially Supported (visual only)**, not "engine present".
- **SVG**: no SVG-specific code; SVG nodes are cloned by DOM flattening. Status: **Unknown**.
- **CSS animations**: `animation`/`transition` are copied as computed properties
  (`STYLE_PROPS`), but @keyframes/rules are not harvested. Status: **Unknown**.
- **WebGL1**: recorder hooks both prototypes (`webgl-recorder.js:45-77`), but replay always
  requests `webgl2` (`extractor.js:601`). Status: **Unknown / not tested**.
- **Cross-origin iframe**: explicitly warned and not recovered (`inspector.js:179-181`).
- **Hidden site dependency**: Tailwind CDN (`extractor.js:213`) and Unicorn CDN
  (`extractor.js:286`) are injected; they are not original-site requests but are external.

## Implementation addendum (commit `fbb48d9`)

The cycle above now has an intelligence wrapper around steps 3-10:

```
inspector click → window.suidExtract(target)        [content/inspector.js:130-140]
    → gatherSignals + classify                      [content/intelligence.js, intelligence-core.js]
    → plan (eligible/selected/rejected)             [intelligence-core.js:plan]
    → window.extractElementData(target)             [existing engines, unchanged]
    → validateHtml + runtimeProbe                   [content/intelligence.js]
    → createResult + storeEvidence                  [chrome.storage.local:extractionEvidence]
    → popup renders capability badges + Diagnostics [popup/main.js:12-72]
```

`background.js:18` injects `intelligence-core.js` and `intelligence.js` before
`inspector.js`. `content/webgl-recorder.js` gained an additive `getContext` hook and
includes `contexts` in its DOM dump; the recorder command log format is unchanged.
Existing fallback paths inside `extractor.js` are untouched; the orchestrator records
them as `fallbacksAttempted` instead of replacing them.

Operational addendum (`f401a61`, `7bbcddd`, `fa60663`): the pipeline now records
`processorTrace` with `applied` flags, so a selected strategy can be checked against the
processor that actually changed the artifact. The orchestrator requests the MAIN-world
recorder dump before detection. `background.js` captures the full visible tab and crops
it with `OffscreenCanvas` because MV3 `captureVisibleTab` has no `clip` option. See
`research/operational-verification/EXECUTION-TRACEABILITY.md` and `CHROME-E2E.md`.

New strategy id introduced during implementation: `StaticCanvasRecovery` — used when a
canvas exists but its drawing context was not observed. This avoids claiming WebGL
recovery without evidence. See `IMPLEMENTATION-REPORT.md` for all deviations.
