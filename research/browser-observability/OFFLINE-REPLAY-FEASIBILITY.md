# Offline Replay / Recovery Feasibility

## What CDP evidence could make offline-capable

| Evidence | Offline use | Proven here? |
|---|---|---|
| Network request URLs / initiators | record dependencies; classify external refs | Yes (metadata captured) |
| Network response bodies | could embed fetched assets/JSON | **Not tested** |
| WebSocket frames | could store a recorded exchange as evidence or fixture | Captured, not replayed |
| Service Worker target URL | evidence of background worker only | Captured, not replayed |
| Script source text | evidence / static analysis | Retrieved, not executed |
| Frame navigation timeline | evidence of iframe structure | Captured, not replayed |

## What it cannot do by itself

- Convert recorded network/WS data into a running local component without the original
  application logic.
- Restore interaction semantics from a request log: a recorded `/api/route?r=detail` call
  shows *that* a route was fetched, not how the SPA state machine behaves under new input.
- Recover WebGL component behaviour — the current recorder remains necessary.
- Replace the existing static and live-recovery paths.

## Relationship to current offline artifacts

Current extracted HTML already embeds DOM/CSS, images and optional WebGL replays. Adding CDP
metadata as *additive evidence fields* would not break those artifacts. No such integration
was performed in this phase.

## Verdict

CDP evidence improves **offline documentation and dependency classification**, not offline
behavioural reconstruction. A future phase would need explicit experiments (response-body
embedding, WS fixture replay) before claiming recovery value.
