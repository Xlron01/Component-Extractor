# WP-EI-10 — Architectural Decision & Implementation Roadmap

This is a plan only. No production engine was modified in this phase.

## 1. What to add

| Layer | Why the code proves the need | Scope |
|---|---|---|
| **Detection Layer** | No classifier exists; decisions are self-contained inside processors (`extractor.js:183-217,219-291,293-340,513-518,643-649`). | `classify(element, context)` → Detected/Suspected/Unknown + evidence. Add `getContext` instrumentation to `webgl-recorder.js` to attribute GL calls to a canvas. |
| **Strategy Planner** | Ordering is a literal array (`extractor.js:1025-1035`) and Mode A bypasses it (`1238-1243`). | Plan object with selected/skipped strategies, reasons, exclusiveWith constraints. Preserve recipe first. |
| **Extraction Orchestrator** | Processors currently self-select and communicate through ad-hoc flags (`liveWebGLCount:578`, `genericReplayCount:733`, marker attributes `780`). | Pass the plan into processors; collect structured fallback events instead of `console.warn`. |
| **Validation Layer** | No validator (`inspector.js:121-127` stores raw HTML). | Independent sandbox probes per `VALIDATION-MODEL.md`. |
| **Unified Result Schema** | Result is `{html, css, mode}` only (`extractor.js:1000-1003,1124`). | Additive fields per `RESULT-SCHEMA.md`; keep old fields. |
| **Evidence Store** | Test knowledge lives in Markdown and ad-hoc scripts. | Aggregate by detection signature, never by site (see `FAILURE-ANALYSIS.md`). |
| **Diagnostics UI** | Popup shows raw HTML only (`popup/main.js:12-16`). | Collapsed panel per `UX-PROPOSAL.md`. |

## 2. What to reorganise

- Move `resolveIntentTarget` (`extractor.js:1212-1222`) into the planner's target step; keep
  its behaviour for comparison sliders.
- Convert processor `return`-on-failure paths (`extractor.js:525,537-540,644-649,707,981-983`)
  into structured fallback events.
- Register the WebGL recorder conditionally: only when a WebGL canvas is Detected and the
  user opts in (today it registers globally on Arm, `background.js:85-92`).
- Make Mode A report *why* the generic replay was skipped (`FrameContextBypass`) instead of
  silently producing a static frame.

## 3. What NOT to touch

- Depth Image recipe shaders/replay (`extractor.js:351-580`) — keep as reference case.
- Generic recorder command log format (`webgl-recorder.js:45-95`) and replay builder
  (`extractor.js:586-637`) — no rewrite in this roadmap.
- Existing DOM/CSS flattening, image inlining, clip-path handling, iframe freeze and
  Unicorn/Spline processors.
- `chrome.storage.local` key `extractedData` and copy/download handlers.
- No pointer-uniform inference, no state-change recorder, no site-specific rules.

## 4. What to defer

| Item | Reason |
|---|---|
| Pointer Uniform Inference | Explicitly out of scope; needs multi-position probing and validation |
| State-change Recorder | Needs a different capture model than a flat draw log |
| Real interaction replay for non-recipe effects | Not proven; must stay `NotRecovered` |
| WebGL1 / SVG dedicated engines | Not tested; declare Unknown until evidence exists |
| Cross-origin iframe recovery | Permission model out of scope |

## 5. Architecture risks

| Risk | Mitigation |
|---|---|
| Planner becomes a second hard-coded hierarchy | Strategies declare preconditions; planner evaluates evidence, not names |
| Double-replay / conflicting engines | `exclusiveWith` + markers already used in code (`extractor.js:780`) become explicit plan constraints |
| Validator false confidence | Automatic checks only set flags; visual fidelity requires human confirmation |
| Recorder arming disturbs browsing | Conditional registration + explicit user action + clear reload notice |
| Result schema bloat | Additive fields; Diagnostics collapsed; capability statuses only |
| Performance: validator opens extra page | Run only on demand / after copy or download, not on every extraction |

## 6. Cost estimate (relative, not committed dates)

| Part | Complexity | Notes |
|---|---|---|
| Detection Layer | M | Most signals already observable; `getContext` attribution is the new piece |
| Strategy Planner | M | Small plan object + processor contract; no engine rewrites |
| Orchestrator refs | M | Touch pipeline loop and failure paths only |
| Validation Layer | L | Sandbox page + probes + manual-review flag |
| Result Schema | S | Additive fields + compatibility test |
| Evidence Store | M | Aggregate counters, no persistence schema beyond storage.local |
| Diagnostics UI | S-M | Collapsed panel above existing result container |
| Tests (real Chrome) | L | Arm/reload flow and validator need browser-level tests, not only harness simulations |

## 7. Acceptance tests for implementation

1. Regression suite from `TEST-COVERAGE-MATRIX.md` rows 1-29 still passes.
2. Recipe priority: armed Depth Image → `SpecializedRecipe`, no generic replay.
3. Armed Star Burst → `GenericWebGLReplay`, `motion=Verified`, `interaction=NotRecovered`.
4. Unarmed Star Burst → `StaticWebGLRecovery`, component status `Static`.
5. Corrupted texture → fallback visible, failure reason `ReplayFailure`, status `Partial`.
6. `chroma-current` → skipped strategy reason `FrameContextBypass`, no silent success.
7. Cross-origin iframe → `Failed / InaccessibleIframe`.
8. Offline gate → 0 external requests and unchanged capability statuses.
9. Real Chrome Arm→Reload flow verified (not simulated).
10. Popup card shows per-capability statuses; raw HTML only under Diagnostics.

## 8. Execution order

1. Result Schema (additive) + target/classification model — small, unblocks the rest.
2. Detection Layer using existing signals + `getContext` attribution.
3. Strategy Planner + minimal orchestrator changes (keep processor code intact).
4. Validation Layer with the four capability probes.
5. Evidence Store + Diagnostics UI.
6. Full regression and blind re-test; then revisit deferred items in a separate phase.

Each step is independently revertible; none requires rewriting an engine.
