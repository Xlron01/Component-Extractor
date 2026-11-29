# Current Architecture (after CDP Evidence Adapter)

## Production flow

```
popup
  ├─ Inspect Element ──▶ background.injectAndToggle ──▶ content scripts
  │      └─ orchestrate: detect → plan → extract → validate → result
  │             └─ after result: suidObsTake → browserObservability evidence
  ├─ Arm WebGL / Calibrate ──▶ recorder + pointer calibration
  ├─ Enable Observability ──▶ confirm → debugger permission → suidObsActivate (active tab)
  └─ Diagnostics / Browser Observability sections
```

## File map

| File | Role |
|---|---|
| `manifest.json` | `optional_permissions: debugger`; no mandatory dependency |
| `background.js` | existing message router + four `suidObs*` handlers |
| `background/observability.js` | isolated CDP adapter: activate/take/detach/status, bounded normalized events |
| `content/intelligence.js` | orchestrator, additive `takeObservability()` after result creation |
| `content/intelligence-core.js` | result schema + additive `operationId` |
| `popup/index.html`, `popup/main.js`, `popup/style.css` | observability button + separate collapsed diagnostics |
| `tests/cdp-adapter.test.js` | 7 adapter/schema tests |

## Invariants

1. No CDP call occurs during ordinary extraction.
2. No strategy, recovery status, fallback or interaction claim is read from observability data.
3. All adapter failures are fail-open; extraction completes first.
4. Evidence is bounded, sanitized, local and detaches after the operation.
5. Existing `{html, css, mode}` contract and all previous engine paths remain intact.
