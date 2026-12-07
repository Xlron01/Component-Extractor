# EVIDENCE-MAP — every conclusion, with its source

## Git evidence (repository history)

| Evidence | What it proves |
|---|---|
| `git log --all --oneline --graph` — 63 commits, 4 branches (`main`, `feature/firefox-support`, `bugfix/firefox-preview-export`, `bugfix/firefox-source-tab-capture`) | the full timeline exists in-repo |
| `d36b2f8` "ready to use only for iframe" — first inspector with the shield walk | the overlay-drilling heuristic is original |
| `git show d36b2f8:content/inspector.js` — "Element targeting — drills through transparent overlays" | mechanism + intent, from the first commit |
| `0581152` "feat: integrate generic WebGL recorder as fallback" — baseline of `research/extraction-intelligence/CURRENT-ARCHITECTURE.md` | the historical architecture is described against this commit |
| `git show 0581152:content/extractor.js` `resolveIntentTarget` (1212-1222) vs current `content/extractor.js:1519` | the clip-path bypass is byte-identical (no regression) |
| `6be159a` "release: Component Extractor 1.1.0 popup, workspace and job manager" — inspector enqueue (`sourceUrl: location.href`, lines 251-257), `_validateSource` (212-219), `runQueuedJob` (84-97) | the iframe defect's shape exists unchanged since 1.1.0 |
| `git show 6be159a:popup/main.js` `startSelection` → `send('suidSelectComponent')` | the queue flow was already a primary path in 1.1.0 |
| `git log --all --diff-filter=D` — no `site-inspect/` deletion | the historical harness was never committed (it is absent, not deleted) |
| `git worktree add` of `d15b2fd` + `git archive d15b2fd` → `/home/nullshell/.crr-hist` (build SHA `bcd2ed40…`) | the historical build used in Phase 4 is the real historical code |

## Document evidence (in-repo research)

| Document | What it proves |
|---|---|
| `research/operational-verification/CHROME-E2E.md` | the historical manual/automated flow on real Chrome (Arm → reload → Inspect Element → click), incl. `site-inspect/chrome_e2e.js` (harness absent today) |
| `research/operational-verification/E2E-SCENARIO-MATRIX.md` | the 11 historical cases + 5 failure cases; iframe cases (`mesh-lettering`, `glyph-lottery`, `chroma-current`) and the `comparison-slider` overlay case |
| `research/extraction-intelligence/CURRENT-ARCHITECTURE.md` | the decision-point inventory D1-D14 (targeting, overlay bypass, iframe routing, engine selection) at the Chrome baseline |
| `research/extraction-intelligence/STRATEGY-SELECTION.md`, `VALIDATION-MODEL.md`, `RESULT-SCHEMA.md` | the planner/validator contracts still in use |
| `research/wp-webgl-iframe/ATTEMPT-REPORT.md` | WebGL-**in-iframe** is a distinct, separately-attempted capability (kept distinct from ordinary iframe extraction per the task constraints) |
| `docs/firefox/PREVIEW-EXPORT-ROOT-CAUSE.md`, `docs/firefox/TEST-REPORT.md` | the Firefox-session evidence chain (capture provenance, armed replay, pointer control) |

## Code evidence (current working tree)

| Location | What it is |
|---|---|
| `content/inspector.js` — `getTargetElement` / `CONTENT_ELEMENTS` | overlay drilling + the canvas fix |
| `content/inspector.js` — `resolveExtractionRoot` | the shared iframe root resolver (legacy behavior restored for the queued flow) |
| `content/inspector.js` — enqueue with `...(isTopFrame ? { sourceUrl } : {})`, `frameUrl` | the TAB/FRAME identity split |
| `background/job-manager.js` — `enqueue` (`frameUrl`), `sendMessageToTab(options)`, `_execute` dispatch with `{frameId}` | frame identity as evidence + exactly-once routing |
| `content/extractor.js` — `resolveIntentTarget`, `findLogicalComponent`, `SplineProcessor`, `UnicornProcessor` | the preserved historical selection/recovery mechanisms |
| `content/spec.js` + `tests/spec.test.js` | the Unified Component Specification (Workstream C) |
| `tests/crr-regressions.test.js` | the six regression tests (canvas root, frame identity, real-navigation fail-closed, exactly-once dispatch, replay invariants) |

## Experimental evidence (this session, reproducible)

| Artifact | Command | Result |
|---|---|---|
| `research/historical-workflow/…` (this folder) | — | the three documents |
| Phase-4 side-by-side | `node scripts/historical-replay.mjs <zip>` | see table below |
| CRR matrix (13 cases) | `node scripts/crr-matrix.mjs` | `research/crr-2026-12/results.json` |
| Ablations | `node scripts/crr-ablations.mjs` | `research/crr-2026-12/ablations/results.json` |
| Frozen-animation pointer control | `node scripts/replay-pointer-visual.mjs` | same position 0.00% / different position 89.21% |

**Phase-4 raw output (historical build `bcd2ed40…` vs current `449d5fdf…`):**
```
BUILD: component-extractor-firefox-1.1.0.zip        (historical d15b2fd)
  QUEUE:   job=Failed  error=Dispatch failed: Source tab navigated
  LEGACY:  stored={"len":1053,"mode":"full-document","marker":true,"hasBox":true}
BUILD: component-extractor-firefox-1.1.0.zip        (current working tree)
  QUEUE:   job=Completed  error=-
  LEGACY:  stored={"len":1053,"mode":"full-document","marker":true,"hasBox":true}
```
Interpretation: the historical mechanism never broke (legacy flow passes on **both** builds with identical artifacts); the primary (queue) flow was broken since 1.1.0 and is restored; a Completed job is not by itself treated as extraction success — the artifact's marker (`INNER-RA709XA`) and mode (`full-document`) are the acceptance signal.

## NOT FOUND (stated explicitly)

- The historical E2E harness (`site-inspect/intel_test.js`, `site-inspect/chrome_e2e.js`) and its fixtures/results JSONs — referenced by the reports, absent from git and disk.
- Any automated "training" system — no evidence of one exists; the historical capability came from harness-driven real browsers plus the extension's own selection code.
- Chrome execution of the current changes on this device (no Chrome/Chromium binary).