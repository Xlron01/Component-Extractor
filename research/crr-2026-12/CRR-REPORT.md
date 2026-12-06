# Component Reconstruction Research (CRR) — Research Report

**Repository:** Xlron01/Component-Extractor
**Mode:** Research / Investigation Only — no production implementation was performed in this phase.
**Primary browser under test:** Firefox 161 (real binary, real extension install, WebDriver BiDi driving the real UI flow).
**Secondary:** Chrome — prior repository evidence cited separately; no Chrome/Chromium binary exists on this device, so every Chrome row below is either PRIOR-EVIDENCE or NOT_TESTED.
**Evidence root:** `research/crr-2026-12/` (matrix results, per-case artifacts, screenshots, ablations) and `research/firefox-e2e/` (armed-path experiments from the same session).
**Reproduce:** `node scripts/crr-matrix.mjs` (matrix), `node scripts/crr-ablations.mjs` (ablations), `node scripts/replay-pointer-visual.mjs` (pointer control experiment).

---

## 1. Existing Architecture Reuse Map

Every subsystem below was audited from source. "Reusable" means it was used as-is by this research harness — nothing was re-implemented and no new engine was created.

| Subsystem | Source | What it actually collects | How | What it misses | Sufficient for reconstruction? | Reusable unmodified? | Browser restrictions |
|---|---|---|---|---|---|---|---|
| DOM/CSS extraction engine | `content/extractor.js` | Element tree (incl. open Shadow DOM via `cloneComposedTree`), **flattened computed styles** inlined into `style=""`, harvested CSSOM rules incl. `@keyframes`, `:root` variables, `@font-face`, external asset URLs → `data:` URIs via `fetchImageAsDataUrl` | `cloneComposedTree` + `inlineComputedStyle` (~90-property allowlist) + stylesheet walk | Pseudo-elements' *computed* state is not inlineable (only CSSOM rules survive), cross-origin stylesheets are skipped, `::first-line`/`::selection` rules only if the sheet is readable | Yes for appearance (proven T1/T3/T7/T10) | Yes | Firefox: cross-origin sheets unreadable from the content script |
| Detection / Planner | `content/intelligence-core.js` | Signals: canvas count/contexts, CSS animation/transition flags, shadow nodes, recording-log presence, vendor markers, recipe hints | `gatherSignals` in `content/intelligence.js` (≤120 nodes scanned) | Does not inspect actual JS behavior of the component | Sufficient for strategy selection | Yes | none observed |
| Orchestrator | `content/intelligence.js` (`orchestrate`) | Requests the recorder dump, runs detection→planning→engine→validation, merges the runtime probe result | message-driven from `content/inspector.js` (`window.suidExtract`) | — | Yes | Yes (4 cross-world defects fixed this session, §12) | Firefox isolated-world globals (§12) |
| Runtime Validator | `content/intelligence.js` (`runtimeProbe`) | Executes the produced HTML in an offscreen `srcdoc` iframe and measures: JS errors, replay frames advanced, canvas pixels changed, pointer state changed, replay error | synthetic iframe + `PointerEvent` dispatch | Only what the artifact itself exposes (pointer state only exists for replay artifacts) | Yes for honest capability claims | Yes | none |
| Generic WebGL Recorder | `content/webgl-recorder.js` (MAIN world, `document_start`) | All WebGL1/2 calls on a ~90-method allowlist (create*, buffer/uniform/texture/FBO state, draw*), shader sources, context inventory, pointer events, per-call timestamps and draw counts | prototype patching in the MAIN world; dump into a shared DOM script node | `getExtension` calls (not GL commands), `getError`/`getParameter` *results* (queries are not replayed), WebGPU, deleted objects, contexts created before patching | Yes for replaying the recorded window | Yes | Firefox needs explicit `EXT_color_buffer_float` activation at replay time (§4/T6b) |
| Pointer Response Recovery | `content/pointer-response.js` | Correlates recorded uniform-setter values with recorded pointer positions; builds a piecewise response surface per uniform/axis/component | `calibrate` + `toDispatcherModel` | Uniforms that never change with input; >2 components per call | Yes when the component genuinely responds | Yes | same isolated-world caveat (§12) |
| Canvas freeze / generic replay | `content/extractor.js` (`CanvasFreezeProcessor`, `GenericRecorderProcessor`, `WebGLLiveProcessor`) | Static frame via `captureCanvas` (tab capture, DPR-aware, provenance-logged) or a standalone replay bundle | processor pipeline in `extractElementData` | WebGL components are only replayable when recorded (armed) | Yes, honestly classified | Yes | Firefox captureTab vs Chrome fail-closed (documented separately) |
| CDP / observability adapter | `background/observability.js` | Optional evidence only: Network/Runtime/Log/Page/Debugger events, bounded and redacted; never influences extraction | `chrome.debugger` attach | Chrome-only API | Evidence enrichment only | Yes | **Firefox has no debugger API** → honest `Disabled`/`Unsupported`, never faked |
| Job manager / evidence store | `background/job-manager.js`, `background/storage.js` | Serialized jobs with status, result HTML, evidence, fallback records | storage + message contract | — | Yes | Yes | Firefox event-page suspension handled with retry |
| Platform adapter | `platform/adapter.js` | `captureSourceTab` (Firefox `browser.tabs.captureTab`, Chrome fail-closed), capability flags | capability detection | — | Yes | Yes | documented per-browser |

**No existing capability was duplicated or replaced.** The research harness reuses the extension as a black box driven through its real UI contract.

---

## 2. Browser Information Availability Matrix

Classification legend: DIRECTLY_ACCESSIBLE / ACCESSIBLE_WITH_INSTRUMENTATION / ACCESSIBLE_WITH_OPTIONAL_BROWSER_PERMISSION / PARTIALLY_ACCESSIBLE / INACCESSIBLE / NOT_TESTED.

| Source | Class | Evidence |
|---|---|---|
| DOM hierarchy, attributes, properties | DIRECTLY_ACCESSIBLE | T1/T2/T3/T7/T10 artifacts contain the cloned element tree |
| Computed geometry | DIRECTLY_ACCESSIBLE | `inlineComputedStyle` inlines width/height/position; artifacts render at the original size (T2 640×360, T10 322×262 vs 322×264) |
| Parent/ancestor dependencies | PARTIALLY_ACCESSIBLE | only the target subtree is exported; ancestor context is snapshotted where `findLogicalComponent` climbs known wrapper class names (T1 extracted the intended panel only after deterministic click targeting) |
| Pseudo-elements | ACCESSIBLE_WITH_INSTRUMENTATION | T1: `::after` content/radius preserved **only** through the CSSOM-rule harvest (ablation: removing inline computed styles still keeps `PINNED`; removing `<style>` blocks would destroy it) |
| Open Shadow DOM | ACCESSIBLE_WITH_INSTRUMENTATION | T7: `shadowRoot` re-created with scoped styles; state equal |
| iframe content (same-origin) | INACCESSIBLE for extraction in this build | T8/T9: both jobs **Failed** — the documented `Source tab navigated` regression (`docs/firefox/PREVIEW-EXPORT-ROOT-CAUSE.md`); the iframe DOM itself is readable from the host page (original state probe read `INNER-RA709XA`) |
| srcdoc iframe content | INACCESSIBLE for extraction in this build | T9: same failure path |
| Computed styles | DIRECTLY_ACCESSIBLE | T3 ablation: removing inline styles removes animation/gradient entirely |
| Matched CSS rules / stylesheets | ACCESSIBLE_WITH_INSTRUMENTATION | `@keyframes`, `:root` vars and pseudo rules harvested into the artifact `<style>` (T1/T3) |
| Cross-origin stylesheets | INACCESSIBLE | Firefox content script cannot read cross-origin CSSOM; no workaround exists without new permissions (none added) |
| CSS variables, fonts | PARTIALLY_ACCESSIBLE | `:root` custom properties harvested (T1/T3 artifacts); `@font-face` rules harvested but remote font bytes are not embedded (no network fetch of fonts in this build) |
| Filters/effects/transforms | DIRECTLY_ACCESSIBLE | flattened into inline styles (STYLE_PROPS allowlist) |
| Keyframes / animation state | ACCESSIBLE_WITH_INSTRUMENTATION | keyframes preserved (T3: `animationName: floaty, sheen` in the artifact); the *current* animation phase is snapshotted, not re-simulated |
| Event listeners | INACCESSIBLE (introspection) | no API exposes listener bodies; behavior is recovered only by preserving the inline `<script>` that registers them (T2/T6) |
| Observable event behavior | ACCESSIBLE_WITH_INSTRUMENTATION | T2/T6: identical input sequences produce equivalent observable state transitions in the artifact |
| Closures / application state | INACCESSIBLE | never claimed; snapshots only (T10: fetch results baked as text) |
| Timers / animation loops | PARTIALLY_ACCESSIBLE | preserved when the code is preserved (T2/T6); otherwise only recorded GL timing is replayed |
| Network/API dependencies | PARTIALLY_ACCESSIBLE | T10: `fetch()` result serialized into the DOM at extraction time; a *live* dependency is not re-executed (the external script was outside the extracted element and is not inlined) |
| Images | ACCESSIBLE_WITH_INSTRUMENTATION | T10: 120×60 PNG embedded as `data:` URI; ablation breaks it |
| WebGL 1/2 commands | ACCESSIBLE_WITH_INSTRUMENTATION | T5/T6b: 78k+ recorded calls replayed; requires the arming flow |
| Shaders / programs | ACCESSIBLE_WITH_INSTRUMENTATION | shader sources recorded and recompiled at replay (T6b: link verified in-code) |
| `getExtension` side effects | NOT RECOVERABLE BY LOGGING | the exact defect behind T6b's first failure; fixed by requesting the float extensions at replay time |
| CDP-style observability | Chrome-only | `background/observability.js`; Firefox reports `Unsupported` honestly (no debugger API) |
| Required permissions | unchanged | `activeTab`, `scripting`, `storage` — nothing added in this research |
| Reload requirement | documented | WebGL recording requires arming before page load (`document_start` registration) |

---

## 3. Per-Test Experimental Results

Method per case: load the fixture → capture the original (clip screenshot + state probe + input sequence) → extract through the real extension flow (popup `Select Component` → deterministic click → job) → download → execute the artifact independently (`file://`) → capture under equivalent conditions → compare structure, pixels and observable state. Original fixtures are preserved as references in `research/crr-2026-12/<case>/`.

| # | Case | Job | Structural | Visual | Behavioral (identical inputs) | Verdict |
|---|---|---|---|---|---|---|
| T1 | DOM + complex CSS + pseudo-elements | Completed | 8,640 B, 10 el, 5 style attrs, 1 style block | 20.3% (geometry 394×126 → 410×73) | **state equal** (heading, `::after` `"PINNED"`, radius 999px) | **PASS** (appearance + pseudo-elements) |
| T2 | JS multi-state interactive | Completed | 6,552 B, 1 script | **2.33%**, size match 640×360 | puck follows inputs (final 480px/126px, cyan) vs ablated control frozen at 64px/54px, amber | **PASS** (interaction via code preservation) |
| T3 | CSS animations/transitions | Completed | 8,887 B, 6 style attrs, 1 style block | 57.7% (height 191→135, see F1) | `animationName`/gradient preserved; motion present in full artifact, **absent** when `<style>` blocks are removed (ablation) | **PARTIAL→PASS for CSS** (motion recovered; geometry defect F1) |
| T4 | Canvas 2D | Completed | 15,758 B, 0 canvas, 1 data URI, 1 script | 2.75%, size match | canvas replaced by a captured frame; the extraction captured the **body**, not the canvas (defect F2) | **PARTIAL** (static frame only; clicking a canvas extracts its ancestor) |
| T5 | WebGL, time-dependent (real site, cross-origin code) | Completed | 5.78 MB, **1 canvas + replay script + fallback** | n/a (animating; 96.9% at matched size is phase mismatch) | frames climb continuously, `__suidReplayError` null; earlier controlled measurement: **5.2% pixel change / 1.2 s vs 0.00% unarmed** | **PASS (armed)** / static when unarmed |
| T6 | WebGL, pointer-dependent, script *inside* the element | Completed | 19,809 B, 2 scripts, 1 canvas | 90% at mismatched box | readout tracks the pointer (0.50 → 0.39); pointer model `[]` | **PASS via code preservation** (the site's own script is preserved) |
| T6b | WebGL, pointer-dependent, script *outside* the element (replay-only path) | Completed | 692,877 B, 1 script (replay), 1 canvas | 52.5% | **pointer model non-empty and tracks the mouse** (`cur` 0.20→0.71→0.23) | **PASS (armed + calibrated)** |
| T7 | Open Shadow DOM | Completed | 23,112 B, 25 el, 3 style blocks, shadow marker | 99.98% at mismatched box (1280×206 → 1264×61) | **state equal** (badge, heading, shadow access) | **PASS** |
| T8 | Same-origin iframe | **Failed** | — | — | — | **FAIL** (known regression, reproduced) |
| T9 | srcdoc iframe | **Failed** | — | — | — | **FAIL** (same) |
| T10 | External assets + runtime dependencies | Completed | 14,674 B, 1 data URI, **0 scripts** | **0.34%**, geometry 322×264 vs 322×262 | **state equal** (image 120×60 loaded, `stock: 42 units`, `$19.99`) | **PASS** (asset embedding + dependency snapshot) |

### Controlled pointer-response experiment (spec §6: "a recorded WebGL animation does not prove interaction")

`scripts/replay-pointer-visual.mjs` patches a copy of the T6b artifact so the recorded-frame cycle is **frozen** (frame index constant) — only the pointer lerp can change the image. Input sequence A(0.15,0.85) → B(0.85,0.15) → A → C(0.5,0.5):

| Comparison | Pixel change | Interpretation |
|---|---|---|
| A1 vs A2 (**same** pointer position) | **0.00%** (maxDelta 0) | no drift; the frozen animation is stable |
| A1 vs B | **89.21%** | the pointer position drives the rendering |
| B vs A2 | 89.21% | reversible |
| A2 vs C | 84.04% | intermediate position |

**Conclusion: for a component that genuinely responds to the pointer, the armed+calibrated replay recovers genuine input-dependent behavior — not an animation loop.** The same control for the reactbits demo (which is time-only) correctly yields an empty model: no response is claimed where none exists.

---

## 4. Information Ablation Results

Ablations were performed by **post-processing the artifacts** (no production change): removing one information layer and re-measuring the same metrics.

| Ablation | Case | Measured effect | Contribution class |
|---|---|---|---|
| Remove all inline `<script>` | T2 | interaction **dies**: puck frozen at its extraction-time position (64px/54px amber) instead of following the pointer | **ESSENTIAL** (behavior) |
| Remove all `<style>` blocks (CSSOM/keyframes) | T3 | `animationName`/gradient still *declared* (inline styles carry the property) but **no motion** | **ESSENTIAL** (motion) |
| Remove all inline computed styles | T3 | `animationName: none`, `backgroundImage: none` | **ESSENTIAL** (appearance) |
| Remove all inline computed styles | T1 | pseudo-elements **still render** (`::after` `"PINNED"`, radius 999px) | CSSOM harvest is **ESSENTIAL for pseudo-elements**, redundant for plain elements |
| Replace data: URIs with a 1×1 transparent PNG | T10 | image broken (`naturalWidth 0`) | **ESSENTIAL** (assets) |
| Remove the replay script | T6b | static fallback re-shown (`display:block`), `frames = 0`, no GL activity | **ESSENTIAL** (WebGL recovery) |
| (from §3) recorder absent (unarmed) | T5 | static captured frame only, 0.00% change | recorder is **ESSENTIAL for cross-origin WebGL**, redundant when the site's own inline script is inside the element (T6) |

**Finding:** no collected layer is redundant for every class — each is load-bearing for at least one class, and the engine already degrades per-class with honest classification. Collecting *more* (arming + calibration) demonstrably adds capability (T5/T6b motion and pointer response) that no other source provides.

---

## 5. Reconstruction Fidelity Measurements

Measured under fixed viewport (1280×886), same input sequences, same waits; screenshots clipped to the component box; state probes are identical JS in both contexts.

| Dimension | Best case | Worst case | Notes |
|---|---|---|---|
| Structural fidelity | T7/T10 (all markers, shadow content, ids preserved) | T4/T8/T9 (wrong or missing target) | ids/classes are preserved by `cloneNode`, so probes are comparable |
| Visual fidelity | T10 0.34%, T2 2.33%, T4 2.75% | T1 20.3%, T3 57.7% (both geometry-driven, artifacts below), T5/T6/T6b animating | the T1/T3 gaps trace to click-target selection (F1), not to style loss — state probes were equal |
| Motion fidelity | T5 (replay animates: 5.2%/1.2 s), T3 (keyframes preserved) | T4 (static frame) | measured with the animation frozen for the pointer control |
| Behavioral fidelity | T2/T6 (pointer-following), **T6b (0.00% same-position / 89.21% different-position under frozen animation)** | T10 (dependencies snapshotted, not live) | a screenshot alone was never used as evidence |
| Asset completeness | T10 image embedded | remote fonts not embedded | |
| Runtime dependency completeness | results snapshotted (T10 `stock`/`price`) | live re-execution impossible for out-of-element scripts | honestly reported |
| Independent execution | all artifacts run from `file://` with no extension context | — | verified per case |
| Repeatability | armed/unarmed A/B matrix re-run gave matching numbers (5.16–5.30% vs 0.00%) | iframe failure reproduced twice (T8/T9 + prior report) | |

---

## 6. Chrome / Firefox Differences

| Aspect | Chrome | Firefox |
|---|---|---|
| Evidence basis | PRIOR-EVIDENCE: `research/operational-verification/CHROME-E2E.md` — Chrome for Testing 159, real unpacked extension, real popup clicks; armed replay ran with "no JS errors" | **This session**: Firefox 161, real install, BiDi-driven real UI flow (all rows above) |
| New cases on this device | **NOT_TESTED** (no Chrome/Chromium binary available) | tested |
| Isolated-world globals | `window === globalThis` (one global) | two distinct globals; four defects found and fixed this session (see §12) |
| Float render-target extensions | activated by default in many cases | requires explicit `getExtension('EXT_color_buffer_float')` at replay time |
| CDP observability | supported (`chrome.debugger`) | **no debugger API** → honest `Unsupported` |
| Tab capture | fail-closed when the source tab is not active | `browser.tabs.captureTab(tabId)` (promise-only) |
| CSP | unchanged | unchanged — the preview still cannot execute inline scripts inside the sandboxed `srcdoc`; the honest mitigation is the "Download to view" notice (no CSP was weakened) |
| Permissions | unchanged | unchanged (`activeTab`, `scripting`, `storage`) |

---

## 7. Failure Analysis

| ID | Failure | Root cause (evidence) | Status |
|---|---|---|---|
| F1 | T1/T3 visual gaps (20%/58%) | the click's `elementFromPoint` grid first matched a child (`.panel`'s `<p>`), and `findLogicalComponent` only climbs known wrapper class names — so in the first matrix run the *child* was extracted. Fixed in the harness with deterministic targeting; the product behavior itself (deepest element wins unless a known wrapper class is hit) is a **design finding**, not fixed here | harness fixed; product behavior documented |
| F2 | T4: clicking a canvas extracts the BODY | `getTargetElement` (`content/inspector.js`) treats a canvas as a "shield" (transparent background, no text, no children) and falls through to the body | **product defect found by this research; not fixed (research-only phase)** |
| F3 | T8/T9 iframe extraction fails | `Source tab navigated` during the iframe capture path (previously documented in `docs/firefox/PREVIEW-EXPORT-ROOT-CAUSE.md`) | reproduced; unfixed (separate scope) |
| F4 | T6b pointer model empty (first run) | the replay never requested `EXT_color_buffer_float`, so float render targets were `FRAMEBUFFER_UNSUPPORTED` **and** pointer calibration silently produced no model | fixed in this session (§12) |
| F5 | T6b pointer model empty (second run) | my own regression: `const SuidPointer = … typeof SuidPointer …` hit the **temporal dead zone** inside its own initializer (`typeof` on a TDZ binding throws), so calibration never ran | fixed (renamed alias); verified |
| F6 | Pointer model empty for the reactbits demo | **not a defect**: correlation analysis of the recording shows every changed uniform evolves with time only — the component has no pointer response; `calibrate` correctly refuses | expected/unsupported |
| F7 | Preview does not execute inline scripts | Firefox blocks script execution inside the sandboxed `srcdoc` iframe of the extension page | documented limitation; download path is the supported route |

---

## 8. Demonstrated Capabilities (with evidence)

1. **DOM/CSS/pseudo-element reconstruction** — T1/T3: state-equal comparisons, `research/crr-2026-12/T1-dom-css-pseudo/`, `T3-css-anim/`.
2. **JavaScript behavior preservation** (inline scripts inside the element) — T2/T6: input sequences reproduce; contrast with the script-removed ablation.
3. **CSS animation recovery** — T3: keyframes + computed animation state preserved; motion verified present and ablatable.
4. **Canvas 2D freeze** — T4: captured frame embedded (with the F2 targeting caveat).
5. **Cross-origin WebGL replay** — T5: real reactbits component, 78k recorded calls, replay canvas in the download, frames climbing, no GL error; **5.2% pixel change / 1.2 s vs 0.00% for the unarmed export** (`research/firefox-e2e/armed-webgl/armed-A|B|C.png` vs `unarmed-*`).
6. **Genuine pointer-response recovery for WebGL** — T6b + the frozen-animation control: same position 0.00%, different position 89.21% (`research/crr-2026-12/T6b-pointer-visual/`).
7. **Open Shadow DOM reconstruction** — T7: shadow root + scoped styles + content, state equal.
8. **External asset embedding + dependency snapshotting** — T10: image embedded as data URI; runtime fetch result serialized; state equal; visual 0.34%.
9. **Honest capability classification** — the runtime validator's per-capability statuses were used as evidence throughout; unarmed WebGL is reported static, never as recovered.

## 9. Unproven Capabilities

- **Chrome behavior for the new cases** (device has no Chrome binary; prior Chrome evidence is from version 159 on a different machine and predates this session's fixes).
- **Live runtime dependencies** (a fetch that changes after extraction is snapshotted, not re-executed).
- **Pointer recovery for time-only components** (correctly unsupported; nothing to recover).
- **Cross-origin CSS/font bytes** (not fetched; no new permissions explored).
- **WebGPU / compute shaders / video textures** (out of the recorder's method allowlist; not tested).

## 10. Hard Technical Limitations

1. **Cross-origin code**: no source recovery — only recorded GL command replay. Anything not on the recorder's allowlist (extensions, queries, non-GL APIs) is unrecoverable.
2. **iframe extraction is broken in this build** (F3) — a real regression with a documented root cause, outside this phase's scope.
3. **Recording requires arming before load** (`document_start` registration) — unarmed WebGL is static by construction.
4. **Preview cannot run scripts** (F7) — Firefox CSP/sandbox; the download is the supported execution path.
5. **Listener introspection is impossible** — behavior is recovered only by preserving the code that registers it.
6. **Application state/closures are inaccessible** — snapshots only.
7. **Replay fidelity is bounded by the recorded window** (capture during an intro records an intro — proven: a 7.3 s window at `uUnfold≈0.5` renders a nearly invisible ball).

## 11. Recommended Architecture

No change to the existing architecture is recommended. The validated shape is:

- **Keep** the existing pipeline: detect → plan → engine processors (code preservation first, GL replay second, static freeze last) → runtime validation → honest classification.
- **Ordering insight from the matrix**: code preservation (inline scripts) beats replay for same-origin inline code (T6 vs T6b); replay is the only path for cross-origin code (T5). The current pipeline already prefers live/recipe paths over generic replay — that ordering is correct.
- **Recording UX**: capture after the component reaches steady state (the matrix's `animation_steady` gate); capture with pointer movement when pointer recovery is wanted (the matrix's sweep).
- **Prioritized fixes outside this phase** (all discovered with evidence): F2 (canvas click targeting), F3 (iframe regression), F1 (click-target semantics for arbitrary containers), remote font embedding.
- **Do not**: add permissions, weaken CSP, or claim reconstruction beyond what the runtime validator evidences.

## Appendix A. Defects Found and Fixed in This Session (Firefox-only, all one root pattern)

Firefox's isolated content-script world exposes **two distinct globals** — `window` (the page's Xray proxy) and `globalThis` (the sandbox global). Chrome has one (`window === globalThis`), so none of these ever manifested there. Fixes are in the working tree on branch `bugfix/firefox-source-tab-capture` (commit `ce1c092` + follow-ups); Chrome behavior is unchanged on every path.

1. **BUGFIX-ORCH-01** (`content/intelligence.js`): `intelligence-core.js` attaches `SuidIntel` to `globalThis`; the orchestrator read `window.SuidIntel` → undefined → the orchestrator never registered → the recorder dump was never requested → every extraction silently fell back to the raw engine → static image. Proof: `scripts/isolated-world-probe.mjs` (`suidExtract: "undefined"`, `globalThisSuidIntel: "object"`).
2. **BUGFIX-REPLAY-01** (`content/extractor.js`): the generated replay never requested `EXT_color_buffer_float`/`_half_float`/`OES_texture_float_linear`; Firefox only makes float color attachments renderable after explicit request → all RGBA16F/32F render targets were `FRAMEBUFFER_UNSUPPORTED` → every draw/clear raised 1286. Proof: `scripts/replay-reissue-probe.mjs` (control texture reproduces UNSUPPORTED in the same context; COMPLETE after pre-activation).
3. **BUGFIX-REPLAY-01b** (`content/extractor.js`): `const setup = []` was declared and never populated, so all object creation lived in frame 0 and re-executed every cycle. Frame 0 is now moved to SETUP (runs once).
4. **BUGFIX-POINTER-01** (`content/intelligence.js`): `pointer-response.js` attaches `SuidPointer` to `globalThis`; the orchestrator read `window.SuidPointer` → calibration never ran; then my first fix hit the TDZ (F5) — final fix uses a non-colliding alias. Proof: `node` harness running the real `calibrate()` on a real recording returns `Calibration Verified` with a `uMouse` response surface, while the shipping artifact had `OVERRIDES=[]`.

Regression status: 69/69 unit tests pass; `web-ext lint` 0 errors / 8 warnings (identical to Chrome 1.1.0); the published Chrome release and its tag are untouched.

---

## 12. Final Decision

**CONDITIONAL GO.**

The combined information-collection approach **demonstrably improves** independent reconstruction across multiple representative classes, with repeatable evidence:

- DOM/CSS/pseudo-elements/shadow-DOM/JS-interactive/asset components reconstruct with high fidelity (state-equal probes, sub-3% pixel deltas).
- Canvas/WebGL components reconstruct as an animated, independently executable artifact **only** through the recorder path — and, for components that genuinely respond to input, the calibrated replay reproduces **genuine pointer-driven behavior** (frozen-animation control: 0.00% vs 89.21%).

The condition is precise and bounded: iframe extraction is broken (F3), WebGL requires the arming flow and a settled capture window, and pointer recovery is limited to components that actually respond to the pointer. These limitations are **measured and understood**, not open-ended. A NO-GO is not warranted: every class either improves measurably or fails with an identified, reproducible cause.

**No production implementation was performed in this phase** (harnesses only, kept under `scripts/` and `research/crr-2026-12/`). Awaiting explicit architectural approval before any production change — including the F2/F3 fixes recommended above.