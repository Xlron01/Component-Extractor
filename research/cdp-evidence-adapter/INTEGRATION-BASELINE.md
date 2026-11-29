# WP-CDP-01 — Integration Baseline

HEAD `6a29d4d`, clean tree. Research basis: `research/browser-observability/` (commit `6a29d4d`).

## Production surface

| Area | Current state | Implication for adapter |
|---|---|---|
| Manifest MV3 | `permissions: activeTab, scripting, storage`; `host_permissions: <all_urls>`; no `debugger` | debugger must be **optional_permission**, requested only on explicit user action |
| Background | single classic service worker `background.js`, message listener for injection, capture, arm, fetch, scene | debugger attach/events must live here; add via `importScripts` to keep separation |
| Popup | buttons Inspect, Arm WebGL, Arm+Calibrate, Download Page; result `<pre>` + Diagnostics `<details>` | add one explicit observability toggle and a separate collapsed section; no success badge |
| Orchestrator | `content/intelligence.js` `orchestrate()` → detection → plan → engine → validation → `createResult` | adapter must be called **after** result creation, additively; no access to plan/strategy |
| Result | `{html, css, mode}` + `componentId`, detection, strategy, status, capabilities, evidence, limitations | add `browserObservability` evidence block + additive `operationId`; compatibility untouched |
| Evidence Store | `chrome.storage.local['extractionEvidence']`, last 30 compact records | store bounded observability summary inside that compact record (counts/refs, no payloads) |
| WebGL recorder | MAIN-world `webgl-recorder.js`, commands + pointers; strategies unchanged | adapter does not touch it |
| Cleanup | inspector deactivation, pointer model cleared, recorder registration idempotent | adapter needs its own detach on extraction completion/cancel/close |

## Safest integration point

1. **Activation** — popup button requests `debugger` permission (user gesture) and asks
   background to attach to the currently active tab only.
2. **Capture** — background collects normalized CDP events into a bounded per-tab buffer.
3. **Association** — orchestrator sends `suidTakeObservability` after extraction; background
   returns summary keyed by tab, stops domains and detaches.
4. **Presentation** — popup renders the summary in a separate collapsed Browser
   Observability section; Diagnostics never changes recovery/strategy badges.

## Non-goals confirmed by code

- No path where observability data can influence `I.plan()`, `createResult()` status, or
  fallback behaviour.
- No automatic attach on popup open or on ordinary extraction.
- No response bodies, script sources, cookies or auth headers in the design.
