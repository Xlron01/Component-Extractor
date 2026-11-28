# WP-EI-03 — Extraction Strategy Selection

Design of a planner that decides **before** any processor runs. It must not be a
hard-coded reordering of today's pipeline; today's ordering lives at
`content/extractor.js:1025-1035` and is applied uniformly (with Mode A bypass at
`1238-1243`).

## Planner inputs

```json
{
  "classification": { "...": "see DETECTION-TAXONOMY.md" },
  "context": { "frame": "none|same-origin|srcdoc|cross-origin", "isRootCanvas": true },
  "capabilities": {
    "recorderArmed": false,
    "recordingLogPresent": false,
    "webgl2Available": true,
    "captureVisibleTabAvailable": true,
    "networkFetchAvailable": true
  },
  "userIntent": { "target": "element", "requestedPreservation": "visual|motion|interaction" }
}
```

`recorderArmed` is derived from the DOM recording node (`webgl-recorder.js:78-90`);
`captureVisibleTabAvailable` maps to `background.js:57-79`. All are observable without
element names or URL paths.

## Strategy catalogue and rules

| Priority | Strategy | Required inputs | Recovers | Loses | Forbidden when |
|---|---|---|---|---|---|
| 1 | `SpecializedRecipe` | recipe id + its inputs (e.g. source image URL) | live, interactive where recipe implements it | only one effect | recipe preconditions fail; **never decided by pathname alone in the new planner** — legacy rule at `extractor.js:513-517` remains only as a compatibility gate |
| 2 | `GenericWebGLReplay` | recording log + WebGL2 + one visible canvas + static frame | recorded motion, exact shaders/assets | new input, post-capture state | not armed, empty log, Mode A (currently `extractor.js:1238-1243`), zero-size/offscreen canvas |
| 3 | `StaticWebGLRecovery` | visible canvas + capture permission | one composited frame | motion, interaction | replay already owns the canvas (`data-suid-live` / `data-suid-generic-replay`, `extractor.js:590,723`) |
| 4a | `IframeRecovery` | same-origin/srcdoc frame | cloned frame document + frozen canvases | frame runtime | cross-origin (`inspector.js:179-181`) |
| 4b | `DomCssExtraction` | DOM subtree | computed styles, vars, images | JS state, keyframes | — (baseline) |
| 4c | `Canvas2DStatic` | 2D canvas | one frame | drawing loop | not a "live" claim; no dedicated engine exists today |
| 5 | `StaticImageRecovery` | any rendered element | one image | everything else | when any higher strategy is viable — final fallback only |

## Ordering is conditional, not blind

The stated order (recipe → generic → static WebGL → DOM/iframe/Canvas2D → static image)
is the **starting point**, with these overrides:

1. **Frame context wins over canvas presence.** If `context.frame != none`, the correct
   route may be `IframeRecovery` even when a WebGL canvas is present. This is not a bug
   to hide: it is the observed reason `chroma-current` stayed static in the blind test.
   Planner must record `reason: "frame-context-bypasses-generic-replay"` rather than
   silently pretending replay was attempted.
2. **Mixed components get multiple strategies.** A component with DOM text + WebGL
   canvas + image overlay should produce a plan with regions:
   `DomCssExtraction` for the shell, `GenericWebGLReplay` for the canvas,
   `ImageAsset` for photos. Today processors all run on the whole tree
   (`extractor.js:1025-1035`), which is why conflict flags exist.
3. **No conflicting engines on the same node.** The run sets `liveWebGLCount`
   (`extractor.js:578`) and `genericReplayCount` (`extractor.js:733`); the static freeze
   skips marked nodes (`extractor.js:780`). The planner should express this as an
   explicit `exclusiveWith` constraint, not rely on marker attributes scattered in code.
4. **Recipe precedence is real.** With recorder armed, `depth-image` remained
   `live=1, generic=0` in integration tests; the planner must preserve that by checking
   recipe preconditions first and marking generic as `blocked: recipe-won`.

## Execution contract

The orchestrator passes the plan to processors; each processor declares:
`id`, `appliesTo(plan, node)`, `run(context)`, `produces[]`, `fallbackTo[]`.
Processors stop self-detecting by URL/name (except the legacy recipe, frozen for
compatibility). Failures are recorded as structured events, not only `console.warn`
(`extractor.js:538,665,981,1041`).

## Honesty constraints

- `StaticWebGLRecovery` and `StaticImageRecovery` MUST be reported as `Static`,
  never as live.
- `GenericWebGLReplay` replays recorded frames; report `Motion = Verified`,
  `Interaction = NotRecovered` unless a future phase proves otherwise.
- `SpecializedRecipe` may claim interaction only where the recipe actually implements
  pointer handling (Depth Image's `pointermove` handler in the generated script,
  `extractor.js:482`).
- If a strategy is skipped, the result schema must name the skipped strategy and why.

## Acceptance tests for a future implementation

1. Depth Image with recorder armed → recipe wins, no generic log applied.
2. Star Burst with recorder armed → generic replay, motion verified, interaction not claimed.
3. Star Burst unarmed → static freeze labelled Static.
4. `chroma-current` → iframe route labelled with explicit frame-context reason, not silent static.
5. Component with two canvases → per-node plan with two strategy records.
6. Cross-origin iframe → `Failed / UnsupportedFrame` with evidence, not `Success`.

## Implementation addendum (commit `fbb48d9`)

`plan()` in `content/intelligence-core.js` implements the rules deterministically.
One change from this document: an unobserved canvas uses the new
`StaticCanvasRecovery` strategy instead of being labelled WebGL. Frame context is
implemented by putting `IframeRecovery` before static canvas strategies whenever
`ctx.frame !== 'none'`; the generic recorder is recorded as rejected with
`FrameContextBypass`. Acceptance tests 1-6 above were exercised in
`tests/intelligence.test.js` and the 13-case harness; results are in
`REGRESSION-REPORT.md`.
