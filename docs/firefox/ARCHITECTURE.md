# FIREFOX-PORT-01 — Firefox Architecture

**Principle:** one shared core, one adapter, two build targets. No engine fork.

---

## 1. Layers

```
┌──────────────────────────────────────────────────────────────────────┐
│ Shared core (byte-identical on both targets)                        │
│  content/extractor.js · content/intelligence*.js · content/pointer- │
│  response.js · content/inspector.js · content/webgl-recorder.js     │
│  background/job-manager.js · background/storage.js · background/    │
│  security.js · popup/* · workspace/*                                │
├──────────────────────────────────────────────────────────────────────┤
│ Platform adapter                                                     │
│  platform/adapter.js      — the ONLY file that knows browser         │
│                            differences (detect, capabilities, the    │
│                            recorder-arming divergence, normalized    │
│                            promise/callback wrappers)               │
│  content/recorder-gate.js — Firefox-only static-registration gate    │
│                            (isolated world, document_start)          │
├──────────────────────────────────────────────────────────────────────┤
│ Build targets                                                        │
│  manifest.json                     — Chrome 1.1.0 (untouched)        │
│  build/manifests/firefox.manifest.json — Firefox target              │
│  scripts/build-firefox.mjs         — dist/firefox + deterministic zip│
│  background.js                    — shared, imports platform first  │
└──────────────────────────────────────────────────────────────────────┘
```

## 2. Runtime detection and capability flags

`platform/adapter.js` exposes `SUIDPlatform.createApi(chrome)`:

| Capability | Chrome | Firefox |
|---|---|---|
| `capabilities.debugger` | true | **false** (`chrome.debugger` absent) |
| `capabilities.dynamicContentScripts` | true (`chrome.scripting.registerContentScripts`) | **false** (unsupported) |
| `capabilities.eventPageBackground` | false (service worker) | true (background scripts) |
| `browserName` | `chrome` | `firefox` (via `runtime.getBrowserInfo`) |

Detection is feature-based (`chrome.debugger`, `chrome.scripting.registerContentScripts`, `runtime.getBrowserInfo`), never User-Agent. The same adapter, in node tests, is driven with fake chrome objects for both browsers.

## 3. The two real divergences

### 3.1 WebGL recorder arming

| | Chrome (accepted 1.1.0) | Firefox |
|---|---|---|
| Registration | dynamic `unregisterContentScripts` → `registerContentScripts` at `document_start`, MAIN world | **static** content-script entry in the Firefox manifest (`content/webgl-recorder.js`, `document_start`, MAIN world) |
| Arming | adapter: unregister → set `pointerCalibrationPending` → register → reload | adapter: set `pointerCalibrationPending` → reload |
| Honesty of the log | guaranteed armed by registration | recorder **hooks always**, but `dump()` refuses to emit the log node unless the isolated-world `content/recorder-gate.js` marks the document `on` after reading the persisted flag. No marker (Chrome dynamic registration path) = armed, so **Chrome behavior is unchanged**. |

The gate defaults to `off` immediately and flips to `on` only from the persisted flag — a recording is never fabricated. A disarm event clears the recorded log.

### 3.2 Background lifecycle

Chrome MV3 runs `background.js` as a service worker; Firefox MV3 runs `background.scripts` as an event page. Consequences handled:

- **No in-memory reliance**: the job manager already treats IndexedDB as the source of truth; on event-page restart, jobs resume from storage. Nothing in the queue depends on JS variables surviving.
- `manager.snapshot()` is reconstructed from storage on wake; a job stuck in `Processing` without a stored result is re-driven or failed with a reason — never promoted to `Completed`.
- Import order preserved: `platform/adapter.js` first, then the original modules (identical order to Chrome's `importScripts`).

## 4. Observability (CDP)

`background/observability.js` is a Chrome-only module:

- It is **not shipped** in the Firefox package and not listed in the Firefox manifest `background.scripts`; the shared `background.js` loads it defensively (`try { importScripts(...) } catch {}`).
- The message router returns `{status: 'Unsupported', note: 'Unsupported on this browser'}` for `suidObsActivate/Status/Take/Cancel` when `capabilities.debugger` is false — never a `Failed` status, never a silent no-op, and extraction is unaffected.

## 5. Storage, preview, export (shared, unchanged)

- **Storage**: IndexedDB (`suid-component-store`, schema v2) is the source of truth on both targets; `chrome.storage.local` only carries small metadata/flags. No second schema was created.
- **Preview isolation**: workspace renders in an iframe with `sandbox="allow-scripts"` (no `allow-same-origin`), so previews cannot reach `chrome.*`/`browser.*` or extension storage on either browser.
- **Export**: typed export (current/selected/all eligible) with sanitized filenames; external CDN references are reported, not claimed as offline-ready.

## 6. Known platform differences recorded (not worked around)

| Difference | Impact | Handling |
|---|---|---|
| Firefox `<all_urls>` match pattern does **not** cover `file://` URLs | Extracting from local files is not possible on Firefox (Chrome needs an explicit user toggle) | Documented limitation; the harness serves local test pages over http |
| `browsingContext.create` in Firefox BiDi ignores its `url` (create, then navigate) | harness detail only | works around it |
| BiDi refuses `moz-extension://` navigation unless `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` | harness detail only (testing exception) | set in the harness launcher |
| WebDriver installs unsigned add-ons permanently is refused on Release; temporary install is used | restart evidence requires one re-install in the same profile | documented in TEST-REPORT |
| Chrome Web Store vs AMO distribution | separate artifacts per browser | `docs/firefox/RELEASE-NOTES.md` |