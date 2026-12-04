# Component Extractor 1.1.0 — Firefox — Release Notes

## Summary

Firefox Desktop port of the accepted Component Extractor 1.1.0. Same shared extraction engine, job manager, workspace, library, preview and export; a per-browser platform adapter and manifest. Chrome 1.1.0 is untouched.

## What is the same as Chrome

- Extraction strategies and priority, CSS/Shadow features, WebGL replay machinery, pointer recovery, static fallbacks.
- Popup + single Workspace + serialized Job Manager (concurrency 1) + IndexedDB persistence + Component Library + sandboxed preview + typed export.
- Local-only privacy model.

## What differs on Firefox

| Area | Firefox behavior |
|---|---|
| Background | `background.scripts` (event page) instead of `background.service_worker`; no in-memory reliance, restart-safe. |
| WebGL recorder arming | Static manifest registration + persisted `webglRecorderArmed` flag instead of dynamic `registerContentScripts`; the recorder still hooks at `document_start` in the MAIN world and refuses to emit a log when disarmed. |
| Browser Observability | Unsupported (`chrome.debugger` absent); the module is not shipped and the API reports Unsupported. |
| Identity | `browser_specific_settings.gecko.id = component-extractor@xlron01`, `strict_min_version: 140.0`, `data_collection_permissions.required = ["none"]`. |
| Permissions | `debugger` removed; nothing added. |
| `file://` targets | Unsupported (match-pattern semantics). |

## Artifact

- `component-extractor-firefox-1.1.0.zip` — reproducible build (`npm run build:firefox`), deterministic store-zip, SHA-256 recorded in `dist/` and in the final report.
- `BUILD-INFO.txt` inside the package pins the source commit.

## Verification headline

See `docs/firefox/TEST-REPORT.md` for the full PASS/PARTIAL/FAIL/NOT TESTED/UNSUPPORTED matrix, including real Firefox 161.0 evidence and the exact environment.

## Compatibility

- Firefox 140.0+ (declared), verified on 161.0 Release.
- Firefox for Android is **not** in scope for this release.
- Chrome 1.1.0 (`v1.1.0` tag, published ZIP) unchanged and still the Chrome distribution.