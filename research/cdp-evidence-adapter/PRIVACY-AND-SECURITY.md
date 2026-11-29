# WP-CDP-05 — Privacy and Data Minimization

## Never persisted by default

Cookie values, Authorization headers, tokens/session secrets, request bodies, response
bodies, WebSocket message contents, console message text, exception descriptions, script
source code, private user data.

## Sanitization actually implemented

- `sanitizeUrl()` rebuilds URLs as `origin + pathname` and records only query **keys**;
  keys matching `token|auth|key|session|secret|password|code` are stored as `key=[redacted]`.
- WebSocket events store direction, timestamp and `payloadBytes` only; the unit test
  asserts a secret message string is absent from the serialized summary.
- Console events store level and argument count with `text-not-persisted`; exceptions store
  timestamp with `description-not-persisted`.
- Script events store scriptId, sanitized URL and line span with `source-not-persisted`.
- Service worker targets are origin-filtered to the observed tab to avoid capturing
  unrelated background workers (including the extension's own worker).

## Storage and transmission

Evidence is written only to local `chrome.storage.local['extractionEvidence']` as a compact
summary (status, categories, counts). No network transmission, no telemetry, no external
endpoint. The adapter does not add host permissions.

## Unavoidable metadata exposure

Origin/path of requests, event timestamps, request/script/target identifiers, event counts
and payload sizes are stored. These are necessary for the validated evidence categories and
are documented in the evidence block's `limitations`.

## Access boundaries

Only the tab explicitly selected by the user is attached. No authentication bypass, no
cross-origin iframe access, no response-body retrieval, no CDP on unrelated tabs.
