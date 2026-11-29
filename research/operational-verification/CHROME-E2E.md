# WP-OV-02 — Real Chrome Extension Workflow

Executed with a real Chromium browser and the unpacked extension loaded through
`--load-extension` / `--disable-extensions-except`; the user-facing popup page
(`chrome-extension://<id>/popup/index.html`) was opened and its actual buttons clicked.
Script: `site-inspect/chrome_e2e.js`; evidence: `site-inspect/chrome-e2e/results.json`
and saved output HTML per case.

## Environment

| Item | Value |
|---|---|
| Browser executable | `C:\Users\ahmed\AppData\Local\ms-playwright\chromium-1255\chrome-win64\chrome.exe` |
| Browser version | Chrome for Testing 159.0.8154.6 (Playwright `chromium-1255`) |
| OS | Windows (`win32 10.0.26100`) |
| Extension | unpacked from `C:\Users\ahmed\AppData\Local\Temp\opencode\component-extractor-dev` |
| Extension ID in test | derived per fresh profile (e.g. `lhnnlebgmnfhoipdnfklnjhadepoekci`) |

## Full user flow exercised

Open site → open popup page → (optional) click **Arm WebGL Capture** → wait for reload →
click **Inspect Element** in popup → click the component on the page → wait for popup
result → read capability badges and Diagnostics.

## Results

| Case | Arm | Recorder at `document_start` | Registrations after reload | Popup strategy | Badge | Applied processors |
|---|---|---|---|---|---|---|
| depth-image | yes | true | 1 | `SpecializedLiveRecipe` | Partial | `WebGLLiveProcessor` |
| star-burst | no | n/a | n/a | `StaticCanvasRecovery` | Requires Reload | `CanvasFreezeProcessor` |
| star-burst | yes | true | 1 | `GenericWebGLRecorder` | Partial | `GenericRecorderProcessor` |
| chroma-current | yes | true | 1 | `IframeRecovery` | Static | `FullDocument*` |

- Arm state survived reload: recorder present and exactly one registration in all armed cases.
- The requested component was re-selected after reload and extracted successfully.
- No duplicate registration was observed (`registrations=1`).
- Inspector deactivated after extraction (`inspectorCleaned=true`) and evidence store had
  one compact record per fresh profile.
- Only console warning in the clean armed replay case was Tailwind CDN's development
  warning from the existing processor; no JS errors.

## Bugs found by this test (all fixed and re-tested)

1. Recorder log was never dumped in production → orchestrator now requests it.
2. `chrome.tabs.captureVisibleTab` rejected `clip` → background captures full tab and
   crops with `OffscreenCanvas` using DPR from the content script.
3. Popup showed `[object Object]` as strategy → now uses `selected.strategy`.
4. Depth Image appeared `Static` although `actualRecoveryMode=LiveRecipe` → component
   status no longer becomes Static for live/recovered modes.

## Limits of this test

- It used Playwright driving the popup page as a tab, not a human clicking the browser
  toolbar popup; the same DOM handlers and `chrome.*` APIs were exercised.
- No explicit "Disarm" UI exists; re-arming is idempotent (unregister then register) and
  registration is `persistAcrossSessions:false`. Explicit disarm remains a UX gap.
- `window.suidExtract` was not visible to `page.evaluate` (content scripts run in an
  isolated world); the extraction itself still used it successfully.
