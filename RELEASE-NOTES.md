# Smart UI Decompiler 1.0.0 — Release Notes

## Scope
Chrome MV3 extension for bounded DOM/CSS extraction, offline WebGL replay for supported top-level canvases, pointer response recovery where verified, and honest static fallbacks. **WebGL iframe recovery is unsupported in this accepted release scope.**

## Installation
1. Obtain `smart-ui-decompiler-1.0.0.zip` (or its unpacked folder).
2. Open `chrome://extensions`, enable Developer Mode, click **Load unpacked**.
3. Select the folder containing `manifest.json`.
4. Open any website, click the extension toolbar icon, then **Inspect Element** and click a component.

The repository root can also be loaded directly for development. Extracted artifacts are standalone HTML files; Copy HTML / Download .html are available in the popup.

## Normal extraction
- No debugger permission is requested.
- The extension injects its inspector into all frames it can access.
- Results show Selected strategy, executed processor trace, applied processors, capability statuses, known limitations, and failure reasons.
- Optional extra actions: **Arm WebGL Capture** (reload with recorder), **Arm + Calibrate Pointer**, **Download Page**.

## Optional observability
**Enable Observability** is evidence-only and opt-in. It shows a confirmation dialog, requests the optional `debugger` permission explicitly, captures bounded metadata (max 300 events), redacts sensitive query keys, and never sends data anywhere. Denial or failure leaves ordinary extraction unaffected.

## Capability matrix (accepted scope)
| Capability | Status |
|---|---|
| DOM/CSS extraction, nested elements, CSS variables, scoped styles | Verified |
| CSS animations: shorthand/longhand, multiple animations, keyframes, CSS variables | Verified |
| Missing keyframes | Reported as limitation, no fabricated animation |
| Open Shadow DOM, nested roots, slots, scoped styles | Verified |
| Closed Shadow Root | Explicitly unsupported; never represented as recovered |
| Static Canvas fallback | Verified |
| Generic WebGL recorder replay (top-level) | Verified; reported as recorded replay, not input-responsive |
| Specialized Depth Image recipe | Verified |
| Pointer Response Recovery (supported cases) | Verified |
| iframe extraction / static iframe fallback | Verified |
| WebGL inside iframe (including `chroma-current`) | **Unsupported**; IframeRecovery/StaticFrame with explicit limitation |
| comparison-slider and ordinary DOM pages | Verified |
| Multiple candidate components | Verified isolation |

## Failure and fallback semantics
- `Verified`, `Partial`, `Static`, `Failed`, `Unknown`, `Not Tested`, `Requires Reload` are distinct statuses.
- Selected strategy is not the same as executed processor trace or applied processors.
- Failed replay reveals the embedded static fallback and records `ReplayFailure`; it is never labelled successful replay.
- Generic replay never claims interaction recovery unless a new pointer input demonstrably changes a uniform and frame.
- Observability evidence is diagnostic only and never changes extraction status.

## Known limitations
- WebGL inside iframes is unsupported; see `research/wp-webgl-iframe/ATTEMPT-REPORT.md`.
- Closed Shadow Roots and cross-origin inaccessible documents are unsupported.
- Some extracted pages may reference optional external CDN scripts (Tailwind / Unicorn). Tested artifacts required no network for their verified behavior; optional CDN absence is reported as an external dependency.
- Evidence store keeps the last 30 operations; no time-based expiry and no redaction of full source URLs in extraction results.
- Optional observability sanitizes query values but preserves URL paths; secrets embedded in URL paths are not redacted.
- CDP service-worker reporting fails closed when no reliable tab origin can be derived.

## Build and verification
No bundler is required. The release package is the runtime subset of the repository:
```
manifest.json, background.js, background/observability.js,
content/{extractor.js,inspector.css,inspector.js,intelligence-core.js,
        intelligence.js,pointer-response.js,webgl-recorder.js},
popup/{index.html,main.js,style.css}
```
Build command used for the accepted artifact (PowerShell, from any directory):
```
# copy the runtime subset into smart-ui-decompiler-1.0.0/, then:
Compress-Archive -Path "...\smart-ui-decompiler-1.0.0\*" -DestinationPath "...\smart-ui-decompiler-1.0.0.zip" -CompressionLevel Optimal
```
Verification in this release:
```
node --test tests/intelligence.test.js tests/cdp-adapter.test.js
node intel_test.js
node pointer_e2e.js
node chrome_e2e.js
node chrome_pointer_e2e.js
node final-css-shadow/harness.js
node final-css-shadow/final_output_check.js
node final-css-shadow/extension_css_shadow_check.js
```
Full commands, raw logs and evidence are in the final acceptance report under `research/final-acceptance/`.

No push or store publication was performed.
