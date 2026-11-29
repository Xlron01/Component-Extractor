# WP-CDP-02 — Permission and Lifecycle

## Activation

- `debugger` is declared in **`optional_permissions`** only (`manifest.json`). Ordinary
  extraction never requests it and never attaches CDP.
- The popup button **Enable Observability** first shows an explicit explanation of purpose
  and scope, then calls `chrome.permissions.request({permissions:['debugger']})` inside the
  user gesture (`popup/main.js`).
- After a grant, the popup sends `suidObsActivate` with the active tab id and URL; the
  background adapter attaches to that tab only.
- Repeated clicks are idempotent: `SuidObs.activate()` returns early when status is
  `Attaching` or `Capturing` (`background/observability.js`).
- Attach conflicts are handled: an "already attached" error is reused if it is the same
  session; otherwise status becomes `Failed` with the conflict recorded.

## Binding

The session is bound to one tab id and one extraction operation. The orchestrator calls
`suidObsTake` **after** the result is built and attaches the returned summary to that result
with `componentId` + `operationId`. `take()` stops domains, detaches, and clears buffers.

## Reversal

- `suidObsCancel` detaches immediately and sets `Cancelled`.
- Extraction completion also detaches automatically.
- Permission denial leaves extraction untouched; verified in Chrome (`dom-denied` case:
  strategy `DomCssExtraction`, badge `Partial`, observability `Disabled`).

## Test-environment note

Chrome for Testing did not grant the optional `debugger` permission from an automated popup
click even when the confirmation dialog was accepted. Real-Chrome evidence for enabled
sessions therefore used a **test-only copy** of the extension with `debugger` pre-granted in
`permissions`. The production manifest keeps it optional. The denial path was validated with
the production manifest. This distinction is recorded in `CHROME-VALIDATION.md`.
