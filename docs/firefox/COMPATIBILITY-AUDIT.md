# FIREFOX-PORT-01 — Phase A: Compatibility Audit

**Product:** Component Extractor 1.1.0 · **Scope:** Firefox Desktop port, Chrome preserved
**Audit date:** 2026-12-04 · **Status of this document:** code-inspection complete, real-browser verification pending Phase E–H

---

## A.0 Source baseline

| Item | Value |
|---|---|
| Source branch | `feature/firefox-support` (from `main` @ `23e5378`) |
| Baseline commit | `23e5378` — identical content to accepted `v1.1.0` + README docs commit |
| Published tag | `v1.1.0` — untouched, not modified, not re-pushed |
| Chrome artifact integrity | `v1.1.0` tag and published ZIP not rebuilt; baseline unit tests re-run on branch: **52/52 PASS** |
| Working tree | Clean at branch creation |

Toolchain installed on the port machine (recorded because the original build environment used PowerShell):

| Tool | Version | Source |
|---|---|---|
| Node.js | v20.20.2 (linux-x64) | Official tarball, SHA-256 verified against `SHASUMS256.txt`, installed under `~/.local` |
| npm | 10.8.2 | bundled with Node |
| Firefox | 161.0 | `/usr/bin/firefox` (Release channel) |
| Firefox ESR | not installed | Firefox Release-only matrix entry recorded as NOT TESTED with documented minimum |
| Chrome / Chromium | **not installed** | Chrome real-browser regression on this machine: **NOT TESTED** — deferred before merge |

---

## A.1 Manifest inventory (Chrome 1.1.0 → Firefox mapping)

| Manifest key | Chrome 1.1.0 value | Firefox support | Action taken |
|---|---|---|---|
| `manifest_version` | 3 | MV3 supported | Reuse |
| `name` / `version` / `description` | Component Extractor 1.1.0 | — | Reuse |
| `icons` | 16/48/128 | Supported | Reuse |
| `permissions` | `activeTab`, `scripting`, `storage` | All supported in Firefox MV3 (161) | Reuse |
| `optional_permissions.debugger` | `debugger` | **Not supported in Firefox** | **Removed** from Firefox manifest |
| `action.default_popup` | `popup/index.html` | Supported | Reuse |
| `background.service_worker` | `background.js` | **Not supported** | **Replaced** with `background.scripts` (event page model) |
| `host_permissions` | `<all_urls>` | Supported, user-revocable | Reuse + runtime permission check + clear denial UX (Phase C/E) |
| `content_security_policy` | absent (MV3 default) | MV3 default CSP in Firefox | Reuse default |
| `web_accessible_resources` | not used | — | Not needed |
| `commands` / `externally_connectable` / `chrome_settings_overrides` | not present | — | Not needed |
| Gecko identity | — | — | **Added:** `browser_specific_settings.gecko.id = component-extractor@xlron01`, `strict_min_version` set only as far as tested (see C.4) |
| Data collection declaration | — | Firefox 140+ supports `data_collection_permissions` | **Added:** `required: ["none"]` — verified against actual data paths (Phase I) |

---

## A.2 API usage inventory (production sources: `background.js`, `background/`, `content/`, `popup/`, `workspace/`)

Method: `grep` over every production file; each API judged by supported surface **and** planned real-browser verification (Phase E), never by name alone.

| API/Feature | Chrome behavior | Firefox support | Required action |
|---|---|---|---|
| `chrome.runtime` (46 uses) | Message hub; `sendMessage` promise + callback | Supported (both) | Reuse |
| `chrome.runtime.lastError` (25 checks) | Callback error channel | Supported | Reuse — verified in message tests |
| `chrome.runtime.onMessage` / `onInstalled` | Event listeners | Supported | Reuse |
| `chrome.runtime.getURL` | Asset URLs | Supported | Reuse (guarded in job-manager) |
| `chrome.storage.local` (15 uses) | Small metadata only (flags, calibration, evidence list) | Supported | Reuse |
| IndexedDB (via `background/storage.js`) | Source of truth for jobs/library/results | Supported (Firefox 161) | Reuse + real-browser CRUD/quota tests |
| `chrome.debugger` (8 uses, observability only) | CDP attach/detach/sendCommand/getTargets/onEvent/onDetach | **Unsupported in Firefox** | **Disable feature; capability `Unsupported`; extraction unaffected** |
| `chrome.scripting.executeScript` (5 uses) | Inject files/functions; `allFrames`, `world:'MAIN'` | Supported in Firefox 161 (`world` supported) | Reuse + real-browser verification of MAIN-world stop broadcast |
| `chrome.scripting.insertCSS` | CSS injection | Supported | Reuse |
| `chrome.scripting.registerContentScripts` / `unregisterContentScripts` | Dynamic content scripts (WebGL recorder arming) | **Not supported in Firefox** | **Platform adaptation:** Firefox target ships `content/webgl-recorder.js` as a static manifest content script, gated by the existing `pointerCalibrationPending` storage flag |
| `chrome.tabs.query` / `get` / `update` / `create` / `reload` | Workspace singleton | Supported | Reuse |
| `chrome.tabs.sendMessage` | Main-frame inspector toggle | Supported | Reuse |
| `chrome.tabs.captureVisibleTab` | Canvas compositor capture | Supported (needs activeTab/host permission) | Reuse + real-browser verification |
| `chrome.permissions.contains(['debugger'])` | Observability gate | Supported (API exists; `debugger` value removed from Firefox manifest → always false) | Adapter returns `false` without prompting |
| OffscreenCanvas / createImageBitmap / fetch(dataUrl) | Clip captured frames in background | Supported in Firefox background context | Reuse + real-browser verification |
| `importScripts()` (background.js) | Loads background modules in SW | **NOT available in Firefox MV3 background scripts** — a bare call there throws at load and kills the background before any listener registers | **Adapter fix shipped**: guarded loader `suidImportScripts()`; the Firefox manifest already lists every module explicitly, so nothing depends on it. Verified by real-browser message test. |
| `structuredClone` / `crypto.randomUUID` | Storage helpers | Supported (Firefox 161) | Reuse |
| Blob / `URL.createObjectURL` (workspace preview + export download) | Sandbox preview + download | Supported | Reuse |
| Message passing pattern | `sendResponse` + `return true` (async) | Supported | Reuse |
| Worker/global model | Service worker lifecycle (`onInstalled`, no persistent state assumptions) | Event page lifecycle — **stricter shutdown** | Phase C: no reliance on in-memory job state; IndexedDB is source of truth; duplicate-listener prevention reviewed |
| `eval` / `new Function` | **Not used anywhere** | — | No CSP relaxation needed |
| Inline scripts in extension pages | **None** (all external `src=`) | MV3 default CSP compatible | Reuse default CSP |

Not found in production sources: `browser.*` usage (no polyfill present), `BroadcastChannel`, `chrome.webNavigation`, `chrome.windows`, `chrome.alarms`, XHR, remote code, `document.write`.

---

## A.3 Feasibility decision

| Area | Classification |
|---|---|
| Shared core reuse (extraction engine, job manager, storage, workspace UI, library, export) | **Compatible** — no fork required; `job-manager` is dependency-injected (`create({ storage, chrome, hooks })`), giving a clean adapter seam |
| Messaging / storage / tabs / scripting | **Compatible with verification** — real-browser Phase E tests |
| `chrome.debugger` (Observability) | **Unsupported in Firefox** → optional feature disabled with honest `Unsupported` capability status |
| Dynamic content scripts (recorder arming) | **Unsupported in Firefox** → static-registration adaptation, engine untouched |
| Background lifecycle (SW → event page) | **Compatible with adapter** — no in-memory reliance; restart/recovery tests in Phase C/F |
| WebGL replay / pointer recovery parity | **Unknown until real-browser test** — classified Partial/Unsupported per result, not assumed |
| Architecture threat to Chrome release | **None** — all changes additive on `feature/firefox-support`; Chrome manifest, build and tag untouched |

**Decision:** proceed with a shared core + per-browser adapter/manifest. No engine rewrite. Chrome path forwards `chrome` unchanged at the existing injection point, preserving accepted behavior byte-for-byte.

---

## A.4 Additional findings from real-browser verification (carried into TEST-REPORT)

- **Event-page suspension:** Firefox suspends the non-persistent background between interactions; messages then arrive with "Receiving end does not exist" unless the page is awake. Real-browser probe confirmed responses succeed once the background is alive (6/6 consecutive `suidObsStatus` calls answered). The harness primes messages with retries; no product change was required beyond the guarded import.
- **Recorder arming key semantics:** Chrome arms the recorder by dynamic registration, so `pointerCalibrationPending: false` still records. A Firefox gate keyed on that flag alone would silence the generic recorder — the adapter now also sets a separate `webglRecorderArmed` key (inert on Chrome) that the static gate reads.

## A.5 Open verification items (carried into Phase J test report)

1. `world: 'MAIN'` executeScript stop-broadcast on Firefox 161.
2. `tabs.captureVisibleTab` + OffscreenCanvas clipping on Firefox 161.
3. IndexedDB persistence across browser restart + background event-page restart recovery.
4. Workspace singleton behavior across windows/tab invalidation on Firefox.
5. WebGL recorder static registration + flag gating on Firefox.
6. Pointer recovery (Depth Image / Glass Reveal) parity.
7. Host-permission revocation UX on Firefox.
8. Static content script execution context (MAIN world, document_start) in event-page Firefox.