# Component Extractor — Chrome Extension

Component Extractor captures a chosen page element as a standalone HTML document, then helps you manage many extractions in one local Workspace.

> The engineering background is in [CASE_STUDY.md](CASE_STUDY.md).

## What is included in 1.1.0
- Lightweight toolbar popup: start a selection, see job counts, open Workspace or Library.
- Single reusable Workspace: job queue, search/filter/sort, preview, Recovery Report, Resources, Export and Component Library.
-Serialized job execution with unique operation IDs, retry/cancel, persistent results and 1.0.0 migration.
- Sandboxed preview (no extension APIs available to extracted pages).
- Honest capability statuses: Structure, Appearance, Motion and Interaction.
- Optional, fail-open Browser Observability with explicit debugger permission request.

See [docs/CAPABILITY-MATRIX.md](docs/CAPABILITY-MATRIX.md) and [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md).

## Install
See [docs/INSTALLATION.md](docs/INSTALLATION.md). The packaged ZIP contains `manifest.json` at its root and can be loaded with Chrome Developer Mode or installed from the Store when available.

## Use
1. Click the toolbar icon, then **Select Component**.
2. Click the element on the page. Popup may be closed immediately.
3. Workspace opens with the queued job. Results persist across restarts.
4. Save useful results to the Component Library, then export one, several or all eligible jobs as standalone HTML.

Full guide: [docs/USER-GUIDE.md](docs/USER-GUIDE.md).

## Privacy
Everything is local to the Chrome profile. No account or backend. Optional Observability never sends data. See [docs/PRIVACY.md](docs/PRIVACY.md).

## Build and test
```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-release.ps1
node --test tests/*.test.js
```
Details: [docs/BUILD.md](docs/BUILD.md) and [docs/TESTING.md](docs/TESTING.md).

**WebGL inside iframes is unsupported in this release.** See `research/wp-webgl-iframe/ATTEMPT-REPORT.md`.
