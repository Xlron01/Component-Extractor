# WP-CDP-10 — Security Review

## Permission model

- `debugger` is optional, requested only after an explicit confirmation explaining scope.
- Ordinary extraction never requests or uses it.
- Only the user-selected tab is attached; no automatic attachment to every tab.
- The adapter cannot bypass authentication, CSP, cross-origin restrictions or site permissions.

## Data minimization verified

Unit test asserted that a WebSocket secret string and a URL token value do not appear in the
serialized evidence. Code paths for console text, exception descriptions, response bodies and
script sources are deliberately absent. Service worker targets are origin-filtered to the
observed tab, excluding the extension's own worker.

## Local-only storage

Evidence is written to `chrome.storage.local`; no network transmission, no new host
permissions, no telemetry. The research test copy that pre-granted `debugger` existed only in
the test harness directory and is not part of the production repo.

## Residual risks

- Debugger access is powerful by design; a compromised extension context could inspect the
  attached tab. This is mitigated by optional activation, short lifetime and automatic detach.
- Sanitized endpoints still reveal origin/path and timing; documented as unavoidable metadata.
- The user must understand the confirmation text; no silent activation is performed.

## Verdict

No critical or high-severity issue found within the implemented scope. The design stays
within the browser's own permission model and keeps evidence local and bounded.
