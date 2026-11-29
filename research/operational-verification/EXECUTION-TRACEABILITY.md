# WP-OV-01 — Strategy-to-Execution Traceability

Trace implementation: `f401a61` (invoked processors), `7bbcddd` (applied flag), `fa60663`
(real-Chrome fixes). Evidence: `site-inspect/intel/results.json` (13 cases),
`trace_summary.js`, `chrome-e2e/results.json`.

## Trace fields in the Unified Result

`evidence.strategyToExecution = { selected, executed, applied, failed }` plus
`evidence.processorTrace` (per processor: name, status, applied, optional error),
`evidence.actualRecoveryMode`, and `execution.processors`.

`executed` = processor was invoked. `applied` = processor actually changed the artifact.
The distinction was necessary: without it, all nine processors appeared "executed" in
every case, which hid the fact that the losing engine only returned early.

## Required cases

| Case | Selected | Applied (relevant) | Not applied | Actual mode | Result |
|---|---|---|---|---|---|
| Depth Image (armed) | `SpecializedLiveRecipe` | `WebGLLiveProcessor` | `GenericRecorderProcessor` | `LiveRecipe` | ✅ recipe really ran, generic did not |
| Star Burst (armed) | `GenericWebGLRecorder` | `GenericRecorderProcessor` | `WebGLLiveProcessor` | `RecordedReplay` | ✅ replay really ran |
| Star Burst (unarmed) | `StaticCanvasRecovery` | `CanvasFreezeProcessor` | both replay processors | `StaticFrame` | ✅ no invented replay |
| Iframe / chroma-current (armed) | `IframeRecovery` | `FullDocumentCapture`, `FullDocumentCanvasFreeze` | generic (rejected `FrameContextBypass`) | `StaticFrame` | ✅ no replay claimed |
| Corrupted texture | `GenericWebGLRecorder` | processor invoked, then failed | static fallback revealed | `StaticFrame` | ✅ `ReplayFailure` recorded |

For the corrupted-texture case: `runtime=Failed`, `failureReasons=['ReplayFailure']`,
fallbacks = `GenericWebGLRecorder:Failed` then `StaticImageRecovery:Applied`.

## Gap found and fixed

The baseline planner/result could report a selected strategy without proving execution.
A second gap appeared only in real Chrome: the recorder log was never dumped because the
harness used to dispatch `__suid_dump_webgl__` manually. The orchestrator now dispatches
it (and `postMessage`) and waits 140 ms before detection. `fa60663` also fixed
`captureVisibleTab` clipping (MV3 has no `clip` option) via OffscreenCanvas and DPR.

## Conclusion

Strategy selection and actual execution are now traceable per component. No case in the
matrix selected one engine while a different recovery engine actually produced the
artifact.
