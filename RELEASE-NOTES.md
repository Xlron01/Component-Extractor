# Component Extractor 1.1.0 — Release Notes

## Summary
This release turns the accepted 1.0.0 extraction engine into a manageable product: a lightweight toolbar popup, a single reusable Workspace, serialized multi-extraction jobs, persistent Component Library, sandboxed preview, honest Recovery Report and reliable export. No extraction strategy was added or redesigned. WebGL iframe recovery remains unsupported.

## What's new
- Lightweight popup with idle / active / completed states; no HTML, CSS or strategy details.
- Single race-safe Workspace per Chrome profile; reopening focuses the existing tab.
- Job Manager with unique `operationId`, serialized queue (concurrency 1), explicit status machine, retry/cancel/failure isolation.
- Ten-job multi-tab support; each result keeps its own source and diagnostics.
- IndexedDB persistence with schema version, non-destructive 1.0.0 migration, validation/quarantine, retention caps, Clear History and Delete All Local Data.
- Sandboxed preview (`sandbox="allow-scripts"`, no `allow-same-origin`) with no extension APIs available to extracted content.
- Recovery Report for Structure, Appearance, Motion and Interaction; Advanced Diagnostics keeps strategy/evidence detail out of the main path.
- Component Library and typed export (current / selected / all eligible), with safe filenames and skipped-job report.
- Privacy closure: URL query/fragment/token-path redaction, http(s)-only asset fetch with redirect validation, capped CDP errors/events, optional debugger remains fail-open.

## Compatibility
- Extraction engine, strategy priority, CSS/Shadow features, WebGL replay, pointer recovery and static fallbacks unchanged from the accepted 1.0.0 baseline.
- 1.0.0 local data is migrated into the new Job Manager without silent deletion.
- Manifest name changed from Smart UI Decompiler to **Component Extractor**; version `1.1.0`. No new permissions.

## Verification
- `node --test tests/*.test.js` — 52 passed.
- Existing regression suite (13-case strategy harness, pointer E2E, Chrome E2E, Chrome pointer, CSS/Shadow harness, final serialized artifact checks, extension CSS/Shadow integration) — all passed.
- Packaged 1.1.0 ZIP tested in real Chrome with a clean profile: 10 jobs from 3 local sites, one Workspace, all results correctly attributed, preview isolation verified, export opened offline with 0 external requests, 1.0.0 migration verified.
- Real toolbar popup click was attempted via UI automation but could not be reliably targeted in this environment; it is recorded as NOT TESTED with a manual owner step in the final release report.

## Known limitations
See [docs/KNOWN-LIMITATIONS.md](docs/KNOWN-LIMITATIONS.md). Most importantly: WebGL inside iframes is unsupported; optional CDN dependencies may exist; queue is serialized by design.

## Artifact
ZIP: `component-extractor-1.1.0.zip` — SHA-256 recorded in `research/release-complete/FINAL-RELEASE.md` and the GitHub Release.
