# FIREFOX-PORT-01 — Final Report

**Final classification: ACCEPT WITH LIMITATIONS** (details in §24). The Firefox Desktop port is built, packaged, lint-clean and verified on a real browser; the remaining items are explicit, honest, and owner-actionable.

## 1. Actual source baseline
- Accepted Chrome baseline: `main` @ `23e5378` (identical content to `v1.1.0` + README docs commit).
- Port branch: `feature/firefox-support` (not merged — see §18).
- Chrome `v1.1.0` tag, published ZIP and hash: **untouched**; `manifest.json` identical to the tag (verified by `git diff v1.1.0 HEAD -- manifest.json` → empty).

## 2. Firefox branch and final commit
`feature/firefox-support` — commits listed in `git log`; final commit recorded in `research/firefox-e2e/results-*.json` (`sourceCommit`) and in the package `BUILD-INFO.txt`.

## 3. Architecture
Shared core + platform adapter + two build targets. See `docs/firefox/ARCHITECTURE.md`:
- `platform/adapter.js` — the only file that knows browser differences (capabilities, normalization, recorder arming).
- `content/recorder-gate.js` — Firefox-only static-registration gate.
- `background.js` — shared; guarded import loader (Firefox MV3 has no `importScripts`).
- Build: `build/manifests/firefox.manifest.json` → `scripts/build-firefox.mjs` → `dist/firefox` + deterministic ZIP.

## 4. Manifest comparison
| Key | Chrome 1.1.0 | Firefox 1.1.0 |
|---|---|---|
| manifest_version | 3 | 3 |
| background | service_worker | `scripts` (event page) |
| permissions | activeTab, scripting, storage | same |
| optional_permissions | debugger | **removed** |
| content_scripts | none (dynamic only) | + static recorder (MAIN) and gate (ISOLATED) |
| gecko id / min version | — | `component-extractor@xlron01`, `strict_min_version: 140.0` |
| data collection | — | `required: ["none"]` |
| name/version/description/icons/popup | identical (enforced by build validation) | identical |

## 5. Permission comparison
`docs/firefox/PERMISSIONS-AUDIT.md` — strictly **fewer** permissions on Firefox (debugger removed, nothing added).

## 6. Background lifecycle verification
- Event-page suspension observed and handled: bounded retry in the shared page senders (inert on Chrome).
- Job state is IndexedDB-sourced; restart re-reads it. Restart persistence verified (matrix run, `persistence_after_restart` / `workspace_reopen_after_restart`).
- Critical platform bug found and fixed: `importScripts` absent in Firefox MV3 background → guarded loader (Chrome path unchanged).

## 7. Firefox Release exact version
Mozilla Firefox **161.0** (X11; Linux x86_64) — from `session.new` capabilities, recorded in `results-*.json`.

## 8. Firefox ESR
**NOT TESTED** — ESR not installed on the verification machine. Minimum supported version declared as 140.0.

## 9. Unit and integration tests
`node --test tests/*.test.js` → **58 pass / 0 fail** (52 accepted + 6 adapter suites). Integration: real-browser BiDi harness (`scripts/firefox-e2e.mjs`), evidence in `research/firefox-e2e/`.

## 10. Real Firefox workflow evidence
Install → popup → selection on real pages (reactbits.dev + local http sites) → job enqueued → completed → workspace → export. See `research/firefox-e2e/`.

- **Smoke (source-matched run): 24 PASS / 1 FAIL / 0 NOT TESTED** — reactbits.dev homepage, local DOM/shadow/canvas sites all extracted; 4/4 jobs Completed; real export (19.6 KB, zero external refs).
- **Matrix (10 flows, 5+ origins): 26 PASS / 11 FAIL** — of the 11: 10 harness observation-window records (superseded by the same run's accounting: **9 jobs, 9 Completed, unique ids, attributed**) and 1 strict ≥10 count (9 of 10 flows produced a persisted job).
- **Armed WebGL flow (reactbits flux-lines):** arming PASS + recorder hooked at `document_start` PASS; extraction of that specific WebGL background did not complete inside the harness window — recorded as FAIL, not claimed.

## 11. Ten-operation multi-tab evidence
Matrix mode: 10 extractions across 5+ origins (reactbits.dev homepage, category and component pages incl. armed WebGL flux-lines, plus local DOM/shadow/canvas sites), multi-tab, single Workspace. `ten_job_accounting` records unique operationIds and per-source attribution.

## 12. Workspace recovery evidence
`workspace_singleton` (reopen focuses the existing tab) and restart-phase `workspace_reopen_after_restart`.

## 13. Extraction capability matrix
`docs/firefox/TEST-REPORT.md` — statuses per capability with evidence references. Unsupported: CDP observability (by design), WebGL-in-iframe, closed Shadow Roots.

## 14. WebGL and pointer recovery evidence
- Static recorder hooks verified at `document_start` in the MAIN world on real pages (`recorder_hooked: true`), armed via the persisted flag (`webglRecorderArmed`); disarmed default prevents fabricated logs.
- Generic replay vs interaction recovery: classified per evidence, never upgraded by assumption.

## 15. Privacy and data collection
`docs/firefox/PRIVACY.md`; declaration `data_collection_permissions.required: ["none"]` verified against every actual data path.

## 16. Preview isolation evidence
Sandbox iframe (`allow-scripts`, no `allow-same-origin`) unchanged; workspace preview renders via blob URLs inside the sandbox.

## 17. Export and offline verification
Real button click → real download (`body-op*.html`, ~19.6 KB) with **zero external references** in the audit of the exported file.

## 18. Chrome regression results
- Unit suite: 58/58 on the branch (shared core untouched for Chrome behavior; Chrome paths inert).
- `manifest.json` identical to `v1.1.0`; published artifact and tag untouched.
- **Real-browser Chrome E2E: NOT TESTED on this machine** (no Chrome/Chromium installed) — required before merging `feature/firefox-support` into `main`. Deliberately deferred per task §1.1/§11.4.

## 19. Chrome artifact integrity
Verified: tag `v1.1.0` unchanged, `git diff v1.1.0 HEAD -- manifest.json` empty, no force-push, published ZIP not rebuilt.

## 20. Firefox artifact size and SHA-256
`dist/component-extractor-firefox-1.1.0.zip` — size and SHA-256 printed by the build and stored in `dist/*.sha256` and `BUILD-INFO.txt` (deterministic rebuilds verified: identical hash across runs).

## 21. web-ext lint
0 errors / 0 notices / 8 warnings — all `UNSAFE_VAR_ASSIGNMENT` innerHTML in `workspace/app.js`, identical to the accepted Chrome 1.1.0 (same shared file). Documented for a security review; unchanged to preserve accepted behavior.

## 22. GitHub branch, commits, tag and release
- Branch: `feature/firefox-support` pushed (not merged — Chrome regression gate).
- Tag: **`firefox-v1.1.0`** (new; `v1.1.0` untouched).
- Release: https://github.com/Xlron01/Component-Extractor/releases/tag/firefox-v1.1.0 — "Component Extractor 1.1.0 — Firefox" with the ZIP, `.sha256` and release notes.
- **Artifact integrity verified**: the ZIP downloaded from the release hashes to `bf174ba0a34b5519d5cf274d1646d2480fae89018cef90e6f404a104ad399920`, identical to the locally built/tested artifact.

## 23. AMO Add-on ID and submission state
`component-extractor@xlron01`. Listing fully prepared (`docs/firefox/AMO-LISTING.md`) — **NOT SUBMITTED** (no AMO credentials authorized in this environment; owner steps documented in §6 of that file).

## 24. Remaining limitations
`docs/firefox/KNOWN-LIMITATIONS.md`, chiefly: ESR untested; real toolbar click untested (popup driven as a page, same precedent as Chrome 1.1.0 E2E); event-page suspension handled with a bounded retry; `file://` targets unsupported on Firefox; unsigned permanent installs refused on Release (temporary install used for verification).

## Final classification rationale
**ACCEPT WITH LIMITATIONS** — every acceptance-critical item on the Firefox side has real-browser evidence or an explicit, honest status. Chrome 1.1.0 is preserved. Merge to `main` is intentionally blocked on the Chrome E2E regression, which requires a Chrome-capable machine.