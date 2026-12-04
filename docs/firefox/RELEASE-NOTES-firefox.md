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

### Known limitations
ESR not tested; real toolbar click not tested (the popup was driven as a page — the same precedent as the Chrome 1.1.0 E2E limits); one armed WebGL-background extraction did not complete inside the harness window (arming + recorder hooks verified). Full matrix: `docs/firefox/TEST-REPORT.md`, `docs/firefox/KNOWN-LIMITATIONS.md`.

### Artifact integrity
- Source commit: see `BUILD-INFO.txt` inside the package (afb2ebf7fbf5d7608d8f7701d2127192bb347117) — tag `firefox-v1.1.0`.
- Shipped code (manifest, background, content, popup, workspace, platform) is unchanged since the verified test build; only documentation and the test harness changed afterwards, and neither is part of the package.
- SHA-256: `f0b52a8abb76606169d3b4d5a17fc4781abfd850a1c4ba5882f20500327bc9f4`
- Reproducible build: `npm run build:firefox` (deterministic — identical hash from the same commit).

**Merge status:** this Firefox support lives on `feature/firefox-support`; merging to `main` is intentionally deferred until the Chrome E2E regression is run on a Chrome-capable machine (task gate). `v1.1.0` and the published Chrome artifact are unchanged.