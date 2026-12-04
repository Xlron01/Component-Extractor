<div align="center">
  <img src="assets/icon128.png" alt="Component Extractor logo" width="96" height="96" />

  # Component Extractor

  **Select, manage, preview and export standalone UI components from any web page.**

  A Manifest V3 Chrome extension that captures a chosen page element as a standalone HTML document — with high-fidelity recovery from modern builders like Framer, Webflow, Spline 3D and WebGL scenes — and manages every extraction in one local Workspace.

  [![Version](https://img.shields.io/badge/version-1.1.0-blue.svg)](https://github.com/Xlron01/Component-Extractor/releases)
  [![Manifest V3](https://img.shields.io/badge/manifest-V3-green.svg)](manifest.json)
  [![CI](https://github.com/Xlron01/Component-Extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/Xlron01/Component-Extractor/actions/workflows/ci.yml)
  [![Platform](https://img.shields.io/badge/platform-Chrome%20%7C%20Firefox-lightgrey.svg)](docs/INSTALLATION.md)
  [![Privacy](https://img.shields.io/badge/data-100%25%20local-brightgreen.svg)](docs/PRIVACY.md)

  [Installation](#-installation) · [Quick Start](#-quick-start) · [How It Works](#-how-it-works) · [Documentation](#-documentation) · [Case Study](CASE_STUDY.md)
</div>

---

## ✨ Features

### 🎯 High-Fidelity Extraction
- **Precise element picker** — hover to highlight, click to capture the *exact* node you want. No sibling overfetching, no DOM overclimbing into builder shells.
- **Standalone HTML output** — every export is a self-contained document that opens offline, with CSS variables, root classes, fonts and environment context preserved.
- **Modular processor pipeline** — dedicated processors for Spline backgrounds, Unicorn Studio scenes, Tailwind detection, relative paths and style flattening (see [How It Works](#-how-it-works)).
- **Shadow DOM support** — open and nested shadow roots, slots and scoped styles serialized declaratively.
- **WebGL & motion recovery** — recorded WebGL replay for top-level canvases, static canvas fallbacks, and optional pointer-response calibration. Honest statuses, always: a static frame is never presented as verified motion.

### 🗂️ A Real Workspace, Not Just a Button
- **Lightweight toolbar popup** — start a selection, see job counts, jump to Workspace or Library.
- **Serialized Job Manager** — unique operation IDs, explicit status machine, retry / cancel, failure isolation and multi-tab support (up to 10 jobs).
- **Single race-safe Workspace** — reopening focuses the existing tab; search, filter and sort across all jobs.
- **Persistent results** — IndexedDB storage with schema versioning, non-destructive 1.0.0 migration, validation/quarantine and retention caps.
- **Component Library** — save your best results, organize with categories, re-open and re-export anytime.
- **Sandboxed preview** — `sandbox="allow-scripts"` with no `allow-same-origin`; extracted pages never get extension APIs.
- **Typed export** — export the current job, selected jobs, or all eligible completed jobs, with safe filenames and a skipped-job report.

### 🔍 Honest Reporting & Privacy
- **Recovery Report** — four independent capabilities (Structure, Appearance, Motion, Interaction), each with an explicit status: Verified, Partial, Static, Not Recovered, Unknown or Not Tested.
- **Advanced Diagnostics** — strategy and evidence detail kept out of the main path, available when you need it.
- **100% local** — no account, no backend, no cloud sync. Everything lives in your Chrome profile.
- **Optional Browser Observability** — evidence-only, opt-in, fail-open, with an explicit `debugger` permission request. It performs **zero** network requests.
- **Redaction built in** — URL query values, fragments and token-like path segments are redacted from diagnostics.

---

## 📦 Installation

### From a release (recommended)
1. Download `component-extractor-1.1.0.zip` from the [GitHub Release](https://github.com/Xlron01/Component-Extractor/releases).
2. Extract the ZIP — the folder must contain `manifest.json` at its root.
3. Open `chrome://extensions` and enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder.
5. Confirm **Component Extractor** appears in your toolbar.

### From source
```bash
git clone https://github.com/Xlron01/Component-Extractor.git
```
Then load the repository root as an unpacked extension (steps 3–5 above). No bundler, no dev server, no dependencies to install.

### Upgrading from 1.0.0
Load the new unpacked folder over the old extension. Your local 1.0.0 results are migrated into the new Job Manager — **no data is silently deleted**. Previous jobs appear under History in the Workspace.

> Full details: [docs/INSTALLATION.md](docs/INSTALLATION.md)

---

## 🚀 Quick Start

1. **Click the toolbar icon**, then **Select Component**.
2. **Hover the page** — the element under your pointer is highlighted.
3. **Click the element.** A job is queued with a unique operation ID. You can close the popup immediately.
4. **The Workspace opens** (or focuses if already open) with your queued job. Results persist across browser restarts.
5. **Preview, inspect the Recovery Report**, then save useful results to the **Component Library**.
6. **Export** one, several, or all eligible jobs as standalone HTML files.

**Optional power tools** (never required for ordinary DOM/CSS extraction):
- **Arm WebGL Capture** — for supported top-level WebGL canvases; reload when prompted.
- **Arm + Calibrate Pointer** — only when you intend to test pointer response.
- **Enable Observability** — evidence-only metadata for one extraction; denying it changes nothing.

> Full guide: [docs/USER-GUIDE.md](docs/USER-GUIDE.md)

---

## ⚙️ How It Works

The extractor is structured as a **modular processor pipeline**, so layout engines never fight each other:

```mermaid
graph TD
    A[User Clicks Element] --> B[Precise Element Picker]
    B --> C[extractor.js Pipeline Start]
    C --> D[SplineProcessor: Recover Background Iframes]
    D --> E[RelativePathProcessor: Resolve Absolute URLs]
    E --> F[TailwindProcessor: Autodetect & Inject CDN]
    F --> G[UnicornProcessor: Offline JSON Capture]
    G --> H[StyleFlatteningProcessor: Freeze Bounding Box & Absolute Layouts]
    H --> I[Environmental Variables Extraction]
    I --> J[Compile Final HTML Output]
```

Engineering highlights (full story in the [Case Study](CASE_STUDY.md)):

| Problem | Solution |
|---|---|
| Unicorn Studio origin protection blocks local scene fetches | Background service worker fetches the scene JSON; it's embedded as a local `<script type="application/json">` node — zero network lookups offline |
| Spline 3D backdrops live in sibling `-z-index` iframes | `SplineProcessor` recovers the background container, forces `z-index: 0`, and layers the foreground above it |
| Visual builders trap extraction in editor shells | Exact-node targeting, with stop-words (`w-designer`, `preview-shell`, `editor-wrapper`) bounding any wrapper search |
| Framer-style absolute layouts collapse when isolated | Live `getBoundingClientRect` metrics frozen as inline styles; root width pinned with responsive `max-width: 100%` |
| "Theme shock" — lost CSS variables, fonts, dark mode | All `--custom-properties` bundled into `:root`; original `<html>`/`<body>` classes and styles copied into the export |

---

## 🗃️ Project Structure

```
Component-Extractor/
├── manifest.json            # MV3 manifest (v1.1.0)
├── background.js            # Service worker: messaging, fetches, coordination
├── background/              # Job manager, IndexedDB storage, security, observability
├── content/                 # Extractor pipeline, element inspector, intelligence core,
│                            #   pointer response, WebGL recorder
├── popup/                   # Lightweight toolbar popup
├── workspace/               # Workspace UI (queue, preview, library, export)
├── assets/                  # Extension icons
├── scripts/                 # Release packaging (PowerShell)
├── tests/                   # Node test suites (node:test)
├── docs/                    # User & developer documentation
└── research/                # Engineering reports and release evidence
```

---

## ✅ Capability Matrix (summary)

| Capability | Status |
|---|---|
| DOM/CSS extraction, nested elements, CSS variables, scoped styles | ✅ Verified |
| CSS animations & referenced keyframes | ✅ Verified |
| Open / nested Shadow DOM, slots | ✅ Verified |
| Static Canvas fallback | ✅ Verified |
| Generic WebGL replay (top-level) | ✅ Verified (recorded, not input-responsive) |
| Pointer Response Recovery | ✅ Verified on supported cases (requires calibration) |
| Multi-extraction queue, Workspace, Library, Export, Preview | ✅ Verified in 1.1.0 |
| Closed Shadow Roots | ❌ Unsupported |
| WebGL inside iframes | ❌ Unsupported |

> Full matrix: [docs/CAPABILITY-MATRIX.md](docs/CAPABILITY-MATRIX.md)

---

## 🛠️ Build & Test

**Package a release** (PowerShell — enforces a runtime allowlist, verifies every manifest reference, prints SHA-256):
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

**Run the unit tests** (Node 20+, no dependencies):
```bash
node --test tests/*.test.js
```

**CI** runs both on every push and pull request via [GitHub Actions](.github/workflows/ci.yml), and uploads the packaged artifact.

> Details: [docs/BUILD.md](docs/BUILD.md) · [docs/TESTING.md](docs/TESTING.md)
> 1.1.0 verification: **52 unit tests passed**, full regression suite green, packaged ZIP verified in real Chrome with a clean profile (10 jobs across 3 local sites, offline export with 0 external requests, 1.0.0 migration verified). See [RELEASE-NOTES.md](RELEASE-NOTES.md).

---

## ⚠️ Known Limitations

- **WebGL inside iframes is unsupported** (including `chroma-current`). The bounded recovery attempt was rejected and documented in `research/wp-webgl-iframe/ATTEMPT-REPORT.md`.
- Closed Shadow Roots are unsupported and never represented as recovered.
- Cross-origin inaccessible documents cannot be inspected beyond what the browser exposes.
- Some outputs contain optional external CDN references (Tailwind / Unicorn); verified core behavior does not require them.
- Generic WebGL replay reconstructs recorded draw calls — it is not a full engine.
- Job execution is serialized (concurrency 1) by design; closing a source tab before its job runs fails that job with a clear reason.

> Full list: [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md)

---

## 🔐 Privacy

Everything is local to your Chrome profile — IndexedDB for artifacts, `chrome.storage.local` for metadata. **No account, no backend, no telemetry, no cloud sync.** Asset fetches are HTTP(S)-only with redirect validation; no extraction payload is ever uploaded. Observability stores no message bodies, cookies, tokens or response bodies, and sends nothing.

You stay in control: **Settings → Clear History** (jobs only) or **Delete All Local Data** (jobs, components, diagnostics). Removing the extension removes its profile storage.

> Full policy: [docs/PRIVACY.md](docs/PRIVACY.md)

---

## 📚 Documentation

| Document | Contents |
|---|---|
| [Installation](docs/INSTALLATION.md) | Setup, first run, upgrading |
| [User Guide](docs/USER-GUIDE.md) | Workspace, Recovery Report, Library, Export |
| [Case Study](CASE_STUDY.md) | The five core engineering challenges and their solutions |
| [Capability Matrix](docs/CAPABILITY-MATRIX.md) | What's verified, reported, or unsupported |
| [Known Limitations](docs/KNOWN-LIMITATIONS.md) | Honest constraints of this release |
| [Privacy](docs/PRIVACY.md) | Data handling, permissions, network activity |
| [Build](docs/BUILD.md) · [Testing](docs/TESTING.md) | Packaging and verification |
| [Release Notes](RELEASE-NOTES.md) | What's new in 1.1.0 |

---

## 🤝 Contributing

Issues and pull requests are welcome. Before submitting a PR, please:
1. Run `node --test tests/*.test.js` and make sure everything passes.
2. Keep extraction behavior honest — never present a static frame as verified motion, or generic replay as recovered interaction.
3. Record test results as PASS, PARTIAL, FAIL, NOT TESTED or UNSUPPORTED; preserve failures and document reruns.

---

## 🌐 Chrome & Firefox

| | Chrome | Firefox |
|---|---|---|
| Version | 1.1.0 | 1.1.0 |
| Download | [GitHub Release `v1.1.0`](https://github.com/Xlron01/Component-Extractor/releases/tag/v1.1.0) | [GitHub Release `firefox-v1.1.0`](https://github.com/Xlron01/Component-Extractor/releases/tag/firefox-v1.1.0) |
| Install | [docs/INSTALLATION.md](docs/INSTALLATION.md) | [docs/firefox/INSTALLATION.md](docs/firefox/INSTALLATION.md) |
| Min browser | Chrome MV3 | Firefox 140+ (verified on 161.0) |
| Extraction engine, Job Manager, Workspace, Library, Export | ✅ | ✅ |
| Browser Observability (CDP) | ✅ | ❌ unsupported — reported honestly, not shipped |
| `file://` page targets | toggle | ❌ match-pattern limitation |

Capability-by-capability evidence: [docs/firefox/COMPATIBILITY-AUDIT.md](docs/firefox/COMPATIBILITY-AUDIT.md) · [docs/firefox/TEST-REPORT.md](docs/firefox/TEST-REPORT.md) · [docs/firefox/KNOWN-LIMITATIONS.md](docs/firefox/KNOWN-LIMITATIONS.md)

---

<div align="center">
  <sub>Formerly known as <b>Smart UI Decompiler</b> — renamed to <b>Component Extractor</b> in 1.1.0, with no new permissions.</sub>
</div>
