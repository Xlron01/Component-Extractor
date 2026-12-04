# FIREFOX-PORT-01 — Privacy (Firefox target)

Same product, same local-only model as Chrome 1.1.0. No account, no backend, no sync, no telemetry.

## Data processed locally

| Data | Where it comes from | Stored where |
|---|---|---|
| Page DOM, computed styles, images, WebGL command logs for the selected component | the page the user chooses | IndexedDB (`suid-component-store`), local Chrome profile storage |
| Job records (operationId, sanitized source reference, statuses, result HTML, diagnostics) | extraction flow | IndexedDB |
| Component Library entries | explicit user save | IndexedDB |
| Small metadata: schema meta, migration flags, `pointerCalibrationPending`, `webglRecorderArmed`, evidence list caps (30) | runtime flags | `chrome.storage.local` |

## Network activity

| Path | Behavior |
|---|---|
| Ordinary DOM/CSS extraction | no extension-initiated requests |
| Asset fetch (`fetchImageAsDataUrl`, Unicorn scene) | http(s)-only, redirect-validated, from `background/security.js` |
| Extracted HTML opening offline | may reference CDNs that existed in the source page; reported as external dependencies, never claimed offline-ready unless verified |
| Browser Observability | **Chrome-only** (`chrome.debugger` is not implemented in Firefox); the module is not shipped in the Firefox package |

## Data collection declaration (Firefox 140+)

`browser_specific_settings.gecko.data_collection_permissions.required = ["none"]`.

Every actual data path above is local to the browser profile. No Mozilla-classified collection or transfer exists, so `none` is the accurate declaration — nothing is being hidden by using it.

## User controls

Settings → **Clear History** (jobs only) and **Delete All Local Data** (jobs, components, diagnostics). Removing the add-on removes its profile storage.

## Diagnostics redaction

URL query values, fragments and token-like path segments are redacted in diagnostics. Text deliberately embedded in the page remains part of the extracted artifact by design (identical to Chrome).