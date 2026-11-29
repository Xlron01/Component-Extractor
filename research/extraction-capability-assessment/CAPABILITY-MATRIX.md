# Unified Capability Matrix

Legend: Chrome status = Tested (real Chrome/Vision browser) or Harness-only.
Offline = works without external requests. Iframe = works inside iframe context.

| Capability | Content | Detection | Extraction | Recovery | CDP role | Evidence | Known limits | Chrome | Offline | Iframe | Prereq |
|---|---|---|---|---|---|---|---|---|---|---|---|
| DOM/CSS flattening | HTML structure, computed styles, CSS vars, fonts | DOM namespace + computed styles | `extractor.js` processors, style allowlist | none (visual snapshot) | additive network refs only | `intel/results.json` 13 cases; `chrome-e2e/results.json` | no keyframes, no JS state | Tested | Yes | Yes (same-origin) | none |
| Canvas 2D / Static WebGL frame | canvas pixels | canvas tag + visible clip | `captureVisibleTab` crop via background | one static frame | none | `chrome-e2e` star-burst unarmed; `batch` results | no motion, no 2D replay | Tested | Yes | Static only (Mode A) | recorder not needed for static |
| Generic WebGL replay | WebGL2 command log | recorder log + WebGL2 detected | `buildGenericReplayScript` | recorded frame loop | optional evidence | `pointer-integration/results.json`, `chrome-e2e` | not interactive; FBO visual fidelity not proven for light-follow | Tested | Yes | No (frame bypass) | Arm + reload + log |
| Depth Image live recipe | WebGL2 shader effect | legacy recipe gate only | recipe shader bundle | cursor-following light | none | `chrome-pointer/results.json` | single effect; recipe gate uses pathname/text | Tested | Yes | No | source image available |
| PointerBehaviorRecovery | numeric pointer→uniform | calibration (A-F derived) | response surface on replay | new-input uniform response | none | `chrome-pointer/results.json` (glass artifact changed) | only numeric uniforms; rejected for light-follow | Tested | Yes | No | Calibrate button + enough distinct positions |
| State-change investigation | texture/FBO/buffer mutations | targeted instrument (research) | research replay prototype failed visually | **none** | none | `state-change-recovery/`, `state-change-capture-extension/` | no observable input channel; closed | Tested (negative) | partial | No | isolated research |
| CDP evidence adapter | network/WS/SW/frame/console/script metadata | explicit user activation | background adapter only | **none** | core capability | `cdp-evidence-adapter/evidence/` | metadata-only, optional debugger permission | Tested | evidence local | tab-bound | user consent + debugger |
| Detection Layer | technology + context + confidence | signals from DOM/canvas/recorder | n/a | n/a | none | `intelligence.test.js` (14) | no Shadow DOM/scroll/WebGL1 signals | Tested | n/a | partial | none |
| Strategy Planner | eligible/selected/rejected strategies | detection + capability flags | n/a | n/a | none | `intel/results.json` | one plan per subtree; multi-canvas not per-node | Tested | n/a | partial | none |
| Orchestrator | end-to-end lifecycle | calls detection/planner | wraps engines | calls validator | CDP taken post-result | `operational-verification/EXECUTION-TRACEABILITY.md` | does not own engine internals | Tested | Yes | partial | none |
| Validator | visual/motion/interaction/offline/runtime | runtime probe | offscreen iframe | verdicts only | none | `VALIDATION-RESULTS.md` | visual intentionally Not Tested | Tested | Yes | partial | none |
| Evidence Store | last 30 compact records | from result | storage.local | none | compact CDP summary | `STABILITY-REPORT.md` | no images; no external telemetry | Tested | n/a | n/a | none |

## Important distinction

Capabilities 3 and 5 produce different result labels:
`Animated Replay` (motion Verified, interaction Not Recovered) vs
`Input Responsive` (interaction Verified with new input evidence).
Never collapse them into "Success".
