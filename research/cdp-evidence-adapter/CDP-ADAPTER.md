# WP-CDP-03 — Independent Capture Adapter

Implementation: `background/observability.js`, loaded into the service worker via
`importScripts` in `background.js`. It is self-contained and exposes only
`activate/take/detach/status` to the background message router.

## Lifecycle

1. **Initialize** — listener registration on `chrome.debugger.onEvent` / `onDetach`; state
   starts `Disabled`.
2. **Attach** — `chrome.debugger.attach({tabId},'1.3')`, with conflict handling.
3. **Enable domains** — `Network.enable`, `Runtime.enable`, `Log.enable`, `Page.enable`,
   `Debugger.enable`. Each failure is recorded but does not abort the others.
4. **Capture** — normalized events appended to a bounded 300-item buffer; counters always
   increment, even after truncation.
5. **Normalize** — URLs stripped to origin+path with redacted sensitive query keys; payload
   contents discarded; only sizes/counts retained.
6. **Associate** — `suidObsTake` returns a summary; the orchestrator attaches it to the
   result with componentId and operationId.
7. **Stop / detach** — automatically on `take()` or explicitly on `suidObsCancel`.
8. **Persist** — compact status/category/count summary in `extractionEvidence`.

## Supported categories and protocol events

| Category | Events |
|---|---|
| network | `Network.requestWillBeSent`, `Network.responseReceived` |
| websocket | `Network.webSocketCreated`, `FrameSent`, `FrameReceived` |
| frame | `Page.frameNavigated` |
| console | `Runtime.consoleAPICalled`, `Log.entryAdded` |
| exception | `Runtime.exceptionThrown` |
| script | `Debugger.scriptParsed` (metadata only) |
| service_worker | `chrome.debugger.getTargets()` worker targets, origin-filtered to the observed tab |

## Deliberately not implemented

- `Network.getResponseBody` and response-body persistence.
- `Debugger.getScriptSource` and script-source persistence.
- WebSocket payload content persistence.
- Automatic attach, cross-tab capture, or multi-session concurrency.

## Boundaries

The adapter has no reference to the planner, strategy or result status. It cannot influence
them; its only output is an additive evidence object on an already-built result.
