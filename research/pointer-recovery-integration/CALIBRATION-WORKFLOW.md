# WP-PRI-03 — Calibration Workflow

## User flow

1. User opens popup → **Arm + Calibrate Pointer**.
2. `background.js:81-118` registers the document_start MAIN-world recorder, writes
   `pointerCalibrationPending=true`, and reloads the tab.
3. After the reload, clicking **Inspect Element** shows a prompt: move the pointer across
   the component for ~3 s, then click it (`content/inspector.js:32-45`).
4. The recorder captures pointer events with coordinates, canvas rects, DPR, scroll and
   draw index (`content/webgl-recorder.js`); uniforms are enriched at dump time with
   `uName`, `program` and `draw`.
5. `orchestrate()` asks the recorder to publish the log, runs
   `window.SuidPointer.calibrate(recording)`, clears the pending flag, and only passes a
   model to the replay builder when calibration is `Calibration Verified`.

## Explicit statuses

| Status | Meaning | When emitted |
|---|---|---|
| `Calibration Pending` | flag set, no recording yet | initial value |
| `Calibrating` | (transitional) recorded during the 3 s prompt | reserved |
| `Calibration Verified` | ≥4 samples, ≥3 distinct positions, position model beats time model, held-out error ≤20% range | glass-reveal, depth-image |
| `Calibration Ambiguous` | evidence exists but held-out error >20% range | weak/noisy cases |
| `Calibration Failed` | enough samples but no uniform passed the causal criteria | star-burst, liquid-swap, silk-waves |
| `Calibration Unsupported` | no pointer data / <4 samples | unarmed or plain capture |

Calibration is never mixed with Replay: it runs before the engine call, and the model is
cleared from `window.__suidPointerModel` immediately after `extractElementData` returns.

## Limits

Natural pointer movement is used, not the lab A-F phases. Repeated positions at different
times are required in practice for the time-vs-position comparison; a single sweep is
rejected. The prompt is short and cancellable by simply not clicking an element.
