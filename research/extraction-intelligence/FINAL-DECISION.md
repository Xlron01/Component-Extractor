# WP-EI-10 — Final Decision

Baseline: `0581152` (`05811526344e0b43fdf3f01cffea822f3e72d3e3`).
This phase produced design documents only; production engines were not edited.

## Decision

Build an **Extraction Intelligence** layer as an additive wrapper around the existing
engines. Do **not** replace, delete, or rewrite any current engine.

Required components, and why each is justified by code:

1. **Detection Layer** — justified: the only pre-extraction decisions are
   `win.self !== win.top` (`content/extractor.js:1231-1233`) and a clip-path class heuristic
   (`1212-1222`); technology is otherwise inferred independently inside each processor.
2. **Strategy Planner** — justified: engine order is a literal array
   (`1025-1035`) and Mode A bypasses it entirely (`1238-1243`), which caused the blind-test
   static outcome for `chroma-current`.
3. **Extraction Orchestrator** — justified: processors coordinate through ad-hoc flags
   (`578`, `733`) and marker attributes (`780`); failures are only logged (`1041`).
4. **Validation Layer** — justified: `finishExtraction` stores raw HTML with a toast
   (`inspector.js:121-127`); no capability is independently verified.
5. **Unified Result Schema** — justified: result is `{html, css, mode}`
   (`extractor.js:1000-1003,1124`), so a static frame and an interactive replay look the
   same to the user.
6. **Evidence Store** — justified: knowledge from WP-1/WP-3/WP-4 currently lives in
   Markdown; aggregate-by-signature learning is needed, not site rules.
7. **Diagnostics UI** — justified: popup shows only raw HTML (`popup/main.js:12-16`).

All seven are needed; none is a vanity layer. They are thin: most inputs already exist
in the code today.

## What remains unchanged

- DOM/CSS flattening, relative paths, image inlining, clip-path handling.
- iframe Mode A + canvas freeze + theme fix.
- Unicorn and Spline processors.
- Depth Image specialized live recipe (including its legacy pathname gate — frozen for
  compatibility; the new planner does not adopt name-based detection).
- Generic WebGL recorder and its replay builder.
- Static WebGL / static image fallbacks.
- Storage key, copy/download handlers, popup buttons already present.

## Explicitly deferred

Pointer Uniform Inference, State-change Recording, WebGL1 and SVG dedicated engines,
cross-origin iframe access, and any per-site rules.

## Claims we do NOT make

- No claim that a recorded replay is user interaction.
- No claim that a static frame is live.
- No claim of visual equality from a numeric screenshot diff alone.
- No claim of Canvas 2D, SVG, WebGL1, cross-origin iframe or CSS-keyframe recovery —
  they are `Partially Supported` or `Unknown` per `TEST-COVERAGE-MATRIX.md`.
- No claim the Arm→Reload flow was verified in a real Chrome extension UI: it was
  validated through an injected init-script harness only.

## Success criteria for this phase

- Architecture map derived from real code with file/line references — done in
  `CURRENT-ARCHITECTURE.md`.
- Taxonomy distinguishing Detected / Suspected / Unknown — done in
  `DETECTION-TAXONOMY.md`.
- Conditional strategy selection with honesty constraints — done in
  `STRATEGY-SELECTION.md`.
- Independent validation model separating automatic and manual checks — done in
  `VALIDATION-MODEL.md`.
- Unified result model with per-capability statuses — done in `RESULT-SCHEMA.md`.
- Failure taxonomy from observed incidents — done in `FAILURE-ANALYSIS.md`.
- Test matrix with truthful coverage — done in `TEST-COVERAGE-MATRIX.md`.
- UX and roadmap with risks, costs and acceptance tests — done in `UX-PROPOSAL.md` and
  `IMPLEMENTATION-ROADMAP.md`.

## Difference from previous report (recorded as requested)

- Previous report treated "Canvas 2D" as an existing engine. Code audit shows only a
  generic `CanvasFreezeProcessor` screenshot; no 2D replay engine → now `Partially Supported`.
- Previous report implied broad "SVG and traditional extraction support". No SVG-specific
  code exists → now `Unknown`.
- Previous report listed `chroma-current` as a blind-test replay failure; code confirms
  the cause is the Mode A bypass (`extractor.js:1238-1243`), now classified as
  `FrameContextBypass`, not an engine defect.
- All other reported results (recipe priority, generic replay success, static fallback on
  texture failure, offline playback, context-loss limitation) match the code.

## Status

Phase complete. No implementation started. Next phase must begin with the roadmap order
in `IMPLEMENTATION-ROADMAP.md` §8 and its acceptance tests §7.
