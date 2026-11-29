# WP-CDP-07 — Diagnostics Integration

The popup has a separate collapsed section **Browser Observability** next to Diagnostics. It
renders only `result.browserObservability` and explicitly states: "Evidence only — does not
affect extraction, strategy or recovery status."

## Displayed fields

- capture status
- componentId / operationId
- categories
- event counts (including truncated)
- captured event count
- service worker target count
- console error count
- enabled domains and adapter errors
- limitations

## Deliberately not displayed

- No green "success" badge for observability.
- No change to the capability badges (`visual`, `motion`, `interaction`, `offline`, `runtime`).
- No interaction claim from network/WebSocket activity.
- No raw payloads, script sources or URLs with query values.

## Visual separation

The capability rows and strategy label remain in the main result card; observability is
inside its own `<details>` element, so ordinary users see the extraction result unchanged
and optional technical users can expand evidence details.
