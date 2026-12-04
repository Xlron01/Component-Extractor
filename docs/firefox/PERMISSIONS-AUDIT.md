# FIREFOX-PORT-01 — Permissions Audit (Firefox target)

Reference: `build/manifests/firefox.manifest.json` (source of the shipped Firefox manifest).

| Permission | Where used | Function | Mandatory/Optional | Behavior on denial | Difference vs Chrome |
|---|---|---|---|---|---|
| `activeTab` | `background.js` `injectAndToggle`, `captureCanvas` | Inject inspector scripts/CSS and capture a visible tab **after a user action** | Mandatory | Selection cannot start; user sees a clear error from the failed injection | Same |
| `scripting` | `background.js` (insertCSS, executeScript incl. `world:'MAIN'` stop broadcast) | Content-script injection and cross-frame stop | Mandatory | Selection cannot start | Same |
| `storage` | `background/storage.js`, `content/inspector.js`, `popup/main.js` | Small metadata: schema meta, migration flags, `pointerCalibrationPending`, evidence list | Mandatory | Library/history features degrade; extraction of the current page still works | Same |
| `host_permissions: <all_urls>` | injection + capture + asset fetch paths | Extract from any page the user chooses | Declared (user-revocable in Firefox) | Firefox users can revoke site access; extraction then fails with an explicit error — never silently. Checked at start in the harness flow | Firefox users can revoke per-site dynamically; Chrome grants at install and users toggle in settings |

## Removed relative to Chrome

| Chrome permission | Reason |
|---|---|
| `optional_permissions: ["debugger"]` | `chrome.debugger` is **not implemented in Firefox** (web-ext lint: UNSUPPORTED_API). The observability module is Chrome-only and is not shipped in the Firefox package. No substitute (`webRequest` or otherwise) was added. |

## Not added

No `webRequest`, `cookies`, `history`, `downloads`, `tabs`, `geolocation`, `identity`, or `<all_urls>` broadening. The Firefox target requests strictly **fewer** permissions than Chrome (debugger removed).

## Data collection declaration

`browser_specific_settings.gecko.data_collection_permissions.required = ["none"]`.

Justification (verified against actual data paths in `docs/firefox/PRIVACY.md`): no account, no backend, no telemetry, no network uploads of extraction data; asset fetches are http(s)-only from the page the user is on; observability (Chrome-only) performs no network requests. Declaring `none` is therefore accurate; had any Mozilla-classified transfer existed, it would have been declared instead.