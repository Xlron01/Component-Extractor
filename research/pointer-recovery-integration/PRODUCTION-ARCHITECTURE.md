# WP-PRI-01/02 — Research-to-Production Audit & Architecture

Baseline: HEAD `88df88c`, clean tree, 9 research docs + 38 evidence JSON files,
14/14 unit tests passing. Research reviewed: `CURRENT-CAPABILITIES.md`,
`EXPERIMENT-PROTOCOL.md`, `INPUT-INSTRUMENTATION.md`, `UNIFORM-ANALYSIS.md`,
`CONFOUNDING-ANALYSIS.md`, `MODEL-COMPARISON.md`, `REPLAY-PROTOTYPE.md`,
`GENERALIZATION-RESULTS.md`, `FINAL-DECISION.md` and the raw traces.

## What can be transferred

| Research element | Transfer decision |
|---|---|
| Piecewise lookup + normalization + clamp | **Transfer** as `ResponseSurfaceModel` (small, deterministic, <1 KB) |
| Override dispatcher keyed by program+location | **Transfer** into a separate `UniformOverrideDispatcher`, not into Generic Recorder |
| Static fallback image on failure | **Transfer**: production already embeds `<img data-suid-static-fallback>`; keep it |
| Time animation preserved by replaying recorded frames | **Transfer**: no frame/draw changes |
| Held-out validation protocol | **Transfer** as `InteractionValidation` inside calibration |
| Status vocabulary from WP-PB-08 | **Transfer** additively into Unified Result |

## What needs redesign before production

| Research element | Why | Production design |
|---|---|---|
| Research instrument logged names on each setter | Production log has names only on `getUniformLocation` entries | Enrich the log at dump time (additive join), do not change live call logging format |
| Research calibration used synthetic A-F phases over 3 runs | User cannot run a lab protocol | Short, cancellable natural-pointer calibration with explicit statuses; accept only if enough distinct positions and held-out check passes |
| Prototype built a separate standalone HTML | Production has an existing replay builder | Add optional overrides as a parameter of the existing builder; no second runtime |
| Prototype read `uPointer`/`uLight` models from a static JSON | Names alone are unsafe | Model keyed by `{programId, locationId, name, component}`; name is metadata only |
| Prototype did not validate new input inside extension | Need real evidence | Extend runtime probe with synthetic pointer dispatch and override-state readback |

## Strategy: `PointerResponseRecovery`

Logical composition (separate modules, no Generic Recorder rewrite):

```
webgl-recorder.js (+ additive pointer/uniform enrichment)
        ↓ recording
Pointer Calibration → Response Surface Model → Uniform Identity Mapping
        ↓ model
Generic Replay builder (+ optional overrides) → Override Dispatcher
        ↓ artifact
Interaction Validation (new pointer input) → Unified Result + Evidence
```

Priority: `SpecializedLiveRecipe` → `PointerResponseRecovery` → `GenericWebGLRecorder`
→ static paths. PointerResponseRecovery is only eligible when a verified calibration
exists; otherwise the planner never selects it. On any failure the generic replay and its
static fallback stay intact.

## Non-goals carried forward

No State-change Recording, texture simulation, material replacement, WebGL1, SVG,
iframe-specific pointer support, or per-element recipes.
