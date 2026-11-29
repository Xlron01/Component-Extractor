# WP-CDP-04 — Evidence Schema

The Unified Result gains one additive field:

```
result.browserObservability = {
  status, componentId, operationId, tabId, sessionStartedAt,
  categories: string[],
  counts: { total, network, websocket, frame, console, exception, script, service_worker, truncated },
  capturedEventCount: number,
  evidenceItems: [ { evidenceId, category, eventType, timestamp,
                     frame?, requestId?, targetId?, scriptId?,
                     url: { endpoint, queryKeys }, method?, status?, mimeType?,
                     direction?, payloadBytes?, level?, argumentCount?,
                     captureStatus, sourceProtocolEvent, limitations[] } ],
  serviceWorkers: [ { targetId, url, title, targetType, limitations } ],
  enabledDomains: string[],
  errors: string[],
  limitations: string[]
}
```

`operationId` is also added at the result top level and in the compact evidence-store
record. `{html, css, mode}` remain unchanged.

## Field rules

| Field | Rule |
|---|---|
| `evidenceId` | unique per event, generated from session counter + timestamp |
| `componentId` / `operationId` | copied from the extraction result that requested the evidence |
| `tabId` | debugger target id; never a cross-tab identifier |
| `timestamp` | protocol timestamp when present, otherwise local time |
| `url` | sanitized `{endpoint, queryKeys}` — no query values |
| identifiers | request/message/target/script ids only, never payloads |
| `captureStatus` | `captured` (or failure status at block level) |
| `sourceProtocolEvent` | exact CDP method name for auditable provenance |
| `limitations` | explicit strings such as `metadata-only`, `no-payload-content` |

## Statuses

`Disabled`, `Permission Required`, `Permission Denied`, `Attaching`, `Capturing`,
`Completed`, `Partial`, `Failed`, `Cancelled`.

## Separation from recovery

`status`, `capabilities`, `strategy`, `actualRecoveryMode` and `failureReasons` are never
written by the adapter. Browser observability evidence is presented in its own diagnostics
section with an explicit "Evidence only" note.
