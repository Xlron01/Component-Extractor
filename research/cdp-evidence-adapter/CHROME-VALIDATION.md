# WP-CDP-08 — Real Chrome Validation

Evidence: `evidence/chrome-cdp-results.json`, `evidence/multi-tab.json`.
Environment: Chrome for Testing 159.0.8154.6, Windows `win32 10.0.26100`, unpacked extension.

## Variant note

Production manifest: `debugger` optional, denied by automated click in Chrome for Testing
(permission prompt not grantable in automation). Enabled-session tests used a **test copy**
of the same production files with `debugger` pre-granted; no production file was changed for
that. Denial tests used the real production extension.

| Case | Strategy / badge | Observability | Evidence |
|---|---|---|---|
| dom-disabled | `DomCssExtraction` / Partial | Disabled | 0 events |
| dom-denied (production manifest) | `DomCssExtraction` / Partial | Disabled | 0 events |
| ws-enabled | `DomCssExtraction` / Partial | Completed | script, websocket, frame (49 events) |
| sw-enabled | `DomCssExtraction` / Partial | Completed | script, frame, service_worker (47) |
| spa-enabled | `DomCssExtraction` / Partial | Completed | script, network, frame (51) |
| reactbits-enabled | `DomCssExtraction` / Partial | Completed | script, frame, network, console (114) |
| ws-cancelled | `DomCssExtraction` / Partial | Cancelled | script (3) |

## Multi-tab isolation

Tab A (observability enabled) → `Completed` with counts; tab B extracted afterwards →
`Disabled` with empty evidence. No cross-component leakage
(`evidence/multi-tab.json`).

## Comparison with research baseline

Research baseline (`research/browser-observability/`) saw 54 requests on reactbits, WS
frames, SW target and console events in a Playwright CDP session. The production adapter
captured the same categories (metadata only) in the real extension flow: 114 events on
reactbits, WS lifecycle, SW target, SPA network request and console entries. Strategy and
recovery badges were unchanged in every case.

## Corrections found during validation

- Inspector's capture-phase click handler calls `preventDefault()`, so validation must
  trigger the page interaction **before** activating the inspector.
- CDP reports service workers as type `worker`; the adapter filters by observed-tab origin
  to avoid recording the extension's own worker.
- Repeated popup clicks could focus the popup tab; the adapter derives the observed origin
  from debugger page targets rather than from popup's active-tab query.
