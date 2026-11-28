# WP-EI-06 — Extraction Result & Evidence Model

Today's result is `{ html, css: '', mode }` (`content/extractor.js:1000-1003,1124`). It
carries no information about what was recovered or lost, so a static screenshot and an
interactive replay look identical to the user. Proposed replacement keeps `html` but adds
a structured record.

## Status vocabulary

Applies **per capability** and separately to the component as a whole:

`Verified` | `Partial` | `Static` | `Failed` | `Unknown` | `NotTested` | `RequiresReload`

Never collapse these into one `success` boolean.

## Schema (design)

```json
{
  "schemaVersion": 1,
  "componentId": "c-20261129-001",
  "source": { "url": "https://…", "frame": "none|same-origin|srcdoc|cross-origin" },

  "detection": {
    "technologies": [
      { "name": "WebGL2", "state": "Detected", "confidence": "high",
        "evidence": ["recorder:createProgram", "shader:#version 300 es"] },
      { "name": "CSS", "state": "Suspected", "confidence": "medium",
        "evidence": ["computed:animationName"] }
    ],
    "unknowns": ["which canvas paints the visible result"]
  },

  "strategy": {
    "selected": "GenericWebGLReplay",
    "reason": "WebGL2 Detected; recorder log present; no recipe precondition satisfied",
    "exclusiveWith": ["SpecializedRecipe", "StaticWebGLRecovery"],
    "skipped": [
      { "strategy": "SpecializedRecipe", "reason": "no recipe matched (no URL/name used by planner)" }
    ]
  },

  "fallbacksAttempted": [
    { "strategy": "GenericWebGLReplay", "outcome": "Failed",
      "reason": "ReplayFailure", "error": "GL error during frame: 1281" },
    { "strategy": "StaticWebGLRecovery", "outcome": "Verified" }
  ],

  "status": {
    "component": "Partial",
    "visual": "Verified",
    "motion": "Static",
    "interaction": "NotRecovered",
    "offline": "Verified",
    "runtime": "Verified"
  },

  "capabilities": {
    "visual": { "nonEmpty": true, "missingAssets": [], "visualDiff": 0.08, "manualReview": true },
    "motion": { "framesSampled": 3, "distinctHashes": 1, "loopStable": null },
    "interaction": { "newInputTested": false, "recordedOnly": true },
    "offline": { "blockedRequests": 0, "externalDependencies": ["cdn.tailwindcss.com (unused)"] },
    "runtime": { "jsErrors": 0, "glErrors": 0, "contextLoss": "NotTested", "heapMB": 7.4 }
  },

  "knownLimitations": ["recorded motion only", "uResolution fixed at capture size"],
  "failureReasons": [],
  "evidence": {
    "screenshots": ["original.png", "extracted.png"],
    "recordingLogBytes": 38644,
    "outputBytes": 438868,
    "testIds": ["WP-1-hardening", "WP-4-blind"]
  },

  "html": "…"
}
```

## Concrete examples from real tests

**Depth Image (recipe, recorder armed):**
`component=Partial` (interaction Verified for the recipe, motion Verified, offline
Verified); `strategy.selected=SpecializedRecipe`; `skipped=[GenericWebGLReplay: recipe-won]`.
Observed in integration run: `live=1, generic=0, replayFrames=0`.

**Star Burst unarmed (regression run):**
`component=Static`, `visual=Verified`, `motion=Static`, `interaction=NotRecovered`,
`offline=Verified`; `strategy.selected=StaticWebGLRecovery`; reason
`recorder not armed / no recording log`. Observed: `frozen=1, dataUris=1, errors=[]`.

**Star Burst armed:**
`motion=Verified`, `interaction=NotRecovered` (recorded loop), `component=Partial`.
Observed: `generic=2, replayFrames=22-24`.

**Corrupted texture (failure test):**
`strategy.fallbacksAttempted` includes `GenericWebGLReplay → Failed / ReplayFailure /
GL error 1281`, then `StaticWebGLRecovery → Verified`. Observed: fallback image visible,
canvas hidden, `window.__suidReplayError` set.

**Chroma-current (blind test):**
`strategy.selected=IframeRecovery`, `skipped=[GenericWebGLReplay:
frame-context-bypasses-generic-replay]`, `motion=Static`, reason category
`UnsupportedWorkflow`. Observed: `mode=full-document, frozen=1, generic=0`.

## Backward compatibility

Keep `html`, `css`, and `mode` fields so existing popup/storage code
(`popup/main.js:12-23`) keeps working. New fields are additive; unknown consumers can
ignore them. Persistence stays in `chrome.storage.local` key `extractedData`
(`inspector.js:122`).

## UI mapping

The user-facing card reads `status` + `strategy.selected` + `knownLimitations`;
Diagnostics shows evidence, skipped strategies, and failure reasons. See
`UX-PROPOSAL.md`.

## Implementation addendum (commit `fbb48d9`)

Implemented in `content/intelligence-core.js:createResult` with these differences from
the design sketch:

- `visual` is emitted as `Not Tested` unless an external visual comparison is supplied;
  non-empty HTML alone is **not** treated as verified visual recovery.
- `status.component` becomes `Requires Reload` when the planner flagged a missing
  recorder log, even if `motion=Static`.
- New strategy id `StaticCanvasRecovery` appears for canvases without an observed context.
- Evidence is compact only: HTML byte count, markers, detection confidence and probe
  flags. No screenshots or large assets are stored in the result.
- Backward compatibility is asserted by tests: top-level `html`, `css`, `mode` remain
  exactly as produced by the legacy engine.

Real outputs are in `UNIFIED-RESULT-EXAMPLES.md`; test evidence in `REGRESSION-REPORT.md`.
