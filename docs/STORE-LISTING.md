# Chrome Web Store Listing — Component Extractor 1.1.0

**Name:** Component Extractor

**Short description:** Select, manage, preview and export standalone UI components from any web page.

**Category:** Developer Tools

**Detailed description:**
Component Extractor captures a chosen page element as a self-contained HTML document. It keeps structure, computed styles, scoped CSS, CSS animations and accessible open Shadow DOM content. Supported WebGL canvases can be replayed offline; unsupported effects are reported clearly instead of being silently dropped.

Version 1.1.0 adds a lightweight popup and a single reusable Workspace for managing many extractions from multiple tabs and sites. Jobs are queued safely, results persist locally, previews are isolated, and exports are available per job or in batches.

No account is required. All job data stays in your Chrome profile. Optional Browser Observability requests the debugger permission explicitly and is evidence-only.

**Permission justifications:**
- `activeTab`: act only on the tab where the user starts extraction.
- `scripting`: inject the selector and extraction engine into that page.
- `storage`: keep jobs, results and local settings.
- `debugger` (optional): evidence-only observability session, enabled manually.

**Privacy policy:** `docs/PRIVACY.md` (publish at the Store privacy URL).

**Known limitations:** WebGL inside iframes is unsupported; closed Shadow Roots are unsupported; optional CDN dependencies may exist in extracted pages. See `docs/KNOWN-LIMITATIONS.md`.

**Assets:** 128×128 icon in `assets/`, screenshots captured from the packaged 1.1.0 build in `research/release-complete/evidence/`.
