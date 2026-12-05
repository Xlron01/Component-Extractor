## Component Extractor 1.1.0 — Firefox

Firefox Desktop build of the accepted Component Extractor 1.1.0: the same extraction engine, job manager, workspace, component library, preview and export, with a Firefox platform adapter and manifest. Chrome 1.1.0 is untouched.

### Install
Firefox 140+ (verified on 161.0 Release):
- `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → select this ZIP (or `manifest.json` from `dist/firefox/`).
- AMO listing is prepared but not submitted — see `docs/firefox/AMO-LISTING.md`.

### What differs from Chrome
- Browser Observability (CDP) is **unsupported** on Firefox — the API reports `Unsupported`; the module is not shipped.
- WebGL recorder arming uses a static manifest registration + persisted flag instead of dynamic registration (same accepted behavior).
- `file://` page targets are unsupported on Firefox (match-pattern semantics).
- `debugger` permission removed; nothing added.

### Verified on real Firefox 161.0 (Release)
- Install, popup, real selection and extraction on reactbits.dev and local sites.
- Jobs: smoke 4/4 Completed; matrix 9/9 Completed (unique ids, correct attribution).
- Persistence across a real browser restart: **PASS** (jobs intact, workspace reopens with the same data).
- Workspace singleton: PASS. Real export download: PASS, offline audit shows **zero external references**.
- `web-ext lint`: 0 errors, 0 notices, 8 warnings (innerHTML, identical to Chrome 1.1.0).
- Unit tests: 58/58.

### 1.1.1 — Preview/Export identity fix (BUGFIX-FIREFOX-PREVIEW-01)
- **Root cause**: `captureVisibleTab` captures the ACTIVE tab, and the Workspace tab auto-opens right after the enqueue and becomes active — so captured frames (Canvas/WebGL components) were screenshots of the extension's own Workspace UI (a flat dark surface), not the component. The capture now activates the source tab for the capture and restores the previous tab afterwards.
- The Workspace now shows the extension-produced captured frame as a plain image (MIME-restricted to png/jpeg/webp, size-bounded) outside the sandbox, so the component is visible on Firefox too; the download path was already correct and now contains the right frame.
- Evidence: real reactbits.dev extraction (crystalized ball) — new operationId, 419 KB artifact, captured frame matches the source region; plus harness correlation fixes and 5 new regression tests (63/63 unit tests).

### 1.2.0 — Capture source fix (BUGFIX-FIREFOX-CAPTURE-01)
- **Root cause**: `tabs.captureVisibleTab(windowId)` captures whichever tab is ACTIVE — and the Workspace tab auto-opens right after an enqueue, so captured Canvas/WebGL frames were screenshots of the extension's own Workspace UI instead of the page component.
- **Fix**: Firefox now captures through `browser.tabs.captureTab(sourceTabId)` (promise-only — appending a callback is rejected with "Incorrect argument types"), routed through the platform adapter. Chrome has no captureTab, so it verifies the source tab is the active tab and **fails closed** rather than capturing another tab; it never switches the user's tab.
- **Provenance**: every capture records captureMethod, target tab, crop, scale, output size, byte length and SHA-256 in the operation's result.
- **Evidence**: identical captures (same SHA-256) whether the source tab or the Workspace is active; the deterministic source-vs-workspace test captures the red source canvas (91.4% red, zero Workspace pixels) while the Workspace is active; the real reactbits.dev crystalized-ball component extracts and downloads with the ball visible.

### Post-release fixes included in this build
- The Workspace confirm dialog no longer renders permanently ("Are you sure?" with dead buttons) — the `hidden` attribute now wins over CSS `display`.
- The popup's Completed state has a **Select Component** button again.
- A selection that cannot start now reports the reason instead of silently closing the popup.
- **Preview of captured frames on Firefox**: Firefox blocks images (data:/blob:) inside the isolated preview frame, so captured WebGL/Canvas frames no longer render as an empty box — the preview states this explicitly and "Download to view" (renamed from "Open in new tab", which also fixes an origin-inheritance security issue) downloads the component to open it with its own origin, where the frame renders.
- Inspector→background messages retry when the Firefox background event page is suspended, so a valid click never silently drops the extraction.
All verified on real Firefox 161.0: `scripts/firefox-workspace-check.mjs` — 11 PASS / 0 FAIL.

### Known limitations
ESR not tested; real toolbar click not tested (the popup was driven as a page — the same precedent as the Chrome 1.1.0 E2E limits); one armed WebGL-background extraction did not complete inside the harness window (arming + recorder hooks verified). Full matrix: `docs/firefox/TEST-REPORT.md`, `docs/firefox/KNOWN-LIMITATIONS.md`.

### Artifact integrity
- Source commit: see `BUILD-INFO.txt` inside the package (3f05b8a) — tag `firefox-v1.1.0`.
- Shipped code (manifest, background, content, popup, workspace, platform) is unchanged since the verified test build; only documentation and the test harness changed afterwards, and neither is part of the package.
- SHA-256: `6312d55252a6e09c025efa81918c14cd9e30f5a2530e75f255123df385f58659`
- Reproducible build: `npm run build:firefox` (deterministic — identical hash from the same commit).

**Merge status:** this Firefox support lives on `feature/firefox-support`; merging to `main` is intentionally deferred until the Chrome E2E regression is run on a Chrome-capable machine (task gate). `v1.1.0` and the published Chrome artifact are unchanged.