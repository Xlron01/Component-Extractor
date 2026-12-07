# CORE-RECOVERY-VERIFICATION — Core Recovery Verification & Integration

**Date:** 2026-12-07 · **Branch:** `bugfix/firefox-source-tab-capture` · **HEAD:** `d77df94`
**Verdict:** **CONDITIONAL GO** — the primary path (Select Component → Job Manager) passes all six core cases on Firefox with independent artifact verification; the real SPA failure was root-caused (a dispatch race — corrected) and fixed; WebGL/pointer regression protection confirmed; Chrome verified on 3 of 6 cases (see §5).

---

## 0. State installation (before any change)

| Item | Value |
|---|---|
| Branch | `bugfix/firefox-source-tab-capture` |
| HEAD | `d77df94` ("crr: … fix TDZ regression in BUGFIX-POINTER-01") |
| Fix commits **on this branch** | `ce1c092` (four isolated-world defects) ✓ on branch · `d77df94` (TDZ fix) ✓ on branch |
| **Uncommitted Workstream B/C production changes** (working tree, preserved — no reset/checkout performed) | `content/inspector.js` (+123/−46: canvas root `CONTENT_ELEMENTS`, TAB/FRAME identity split, shared `resolveExtractionRoot`), `background/job-manager.js` (+25: `frameUrl` evidence, frame-routed exactly-once dispatch incl. frame 0), `content/intelligence.js` (+28: additive Unified Spec), `background.js` (spec.js in the legacy inject list), `content/spec.js` (**new**, Workstream C) |
| Uncommitted research changes (separate from B/C) | `scripts/*` harnesses (`crr-matrix`, `core-recovery-verify`, `chrome-core-verify`, `historical-replay`, `spa-identity-probe`, …) and `research/**` evidence |
| Uncommitted tests | `tests/crr-regressions.test.js`, `tests/spec.test.js` (**80/80 pass**) |
| Builds used | the current working tree → `dist/component-extractor-firefox-1.1.0.zip` SHA `5abdbe8c…` (the final gate build) |

## 1. Primary-path core cases (Firefox 161, real extension, `Select Component → Job Manager` only — the legacy path was NOT used)

Per-case recorded identity (verbatim from the job record; final run `core-final.log`):

| Case | tabId | frameId | sourceUrl | selected element | extraction root (artifact) | job | Artifact (independent) |
|---|---|---|---|---|---|---|---|
| C1 regular DOM | 2 | 0 | `…/pseudo-site.html` | `div#panel.panel` | `div.panel` — heading ✓, `::after` `"PINNED"` ✓, radius 18px ✓ | Completed | PASS |
| C2 transparent overlay | 7 | 0 | `…/overlay-site.html` | **`button#realBtn.real-btn`** — drilled through the shield | `button` — "CLICK TARGET", gradient, radius 14px ✓ | Completed | PASS (10.6% visual) |
| C3 child targeting | 11 | 0 | `…/child-site.html` | **`div#beta.item.beta`** — the intended child | `div.beta` — BETA-TARGET-88J2 ✓, **alphaLeak false, gammaLeak false** | Completed | PASS |
| C4 same-origin iframe | 15 | **53687091202** (>0) | `…/iframe-host.html` (**the TAB url** — the frame url kept separately as `inner-doc.html`) | **`div#ibox`** (the inner component) | div — marker `INNER-RA709XA` ✓ | Completed | PASS |
| C5 srcdoc iframe | 19 | 66571993089 (>0) | `…/iframe-host.html` ✓ (frame url `about://srcdoc`) | **`div#ibox`** (the srcdoc content) | div — marker ✓ | Completed | PASS |
| C6 SPA re-render | 23 | 0 | `…/spa-site.html` | `div#view.view` | div — SPA-TARGET-ZR19 ✓ | Completed | PASS (720 B) |

**Evidence:** `research/core-recovery/results.json` + `C*/artifact.html` + `original.png`/`artifact.png`, harness `scripts/core-recovery-verify.mjs` (queue path only). The C6 nuance: the local fixture's 2.5 s re-render did not collide with the ~10 ms click→dispatch window; the REAL SPA failure mode is analyzed and **root-caused differently** in `SPA-IDENTITY-ANALYSIS.md` (§ below) — it was a dispatch race, not node replacement.

## 2. Independent extraction verification (Completed ≠ enough)

Every artifact was opened from `file://` with no extension context:

- **C1**: structure (10 elements, 5 inlined style attrs, 1 style block), CSS (`::after` content + radius verified via computed style in the artifact). **PASS.**
- **C2**: structure (8 elements), CSS (button gradient + radius), the shield is NOT in the artifact (drilled through), no script in the source element → no behavior expected. **PASS** (appearance).
- **C3**: structure with **zero sibling leakage** (ALPHA/GAMMA markers absent), CSS (beta gradient). **PASS** (isolation + correct child).
- **C4/C5**: structure (the inner component with its script), the inner marker present; the box gradient is carried in the artifact's `<style>` block (the harness probe checked the inline attribute — a probe note, not a product gap). **PASS** (content recovery; independent execution).
- **C6**: structure (the re-rendered view with its heading). **PASS** (structure).
- **NOT PROVEN on Firefox in this run**: cross-origin iframes (unsupported by design), remote font bytes (not embedded), live runtime dependency re-execution (snapshot only).

## 3. The real SPA failure — root-caused and fixed (supersedes the CRR hypothesis)

`SPA-IDENTITY-ANALYSIS.md` — the decisive probe on the real Horizon Bloom page proves the original node, its marker, its selector path and its geometry **all survive** the re-render window; the real cause was the Job-Manager dispatch delivering `suidRunJob` to **every frame** for main-frame jobs — an embedded iframe's inspector raced the real result with `Failed: Target element no longer present`. Fixed (always frame-targeted dispatch, including frame 0) and re-proven on the same page: `JOB: Completed`. Regression test: CRR-3/4. The selector+geometry re-identification strategy was **evaluated and not implemented**: unnecessary for this failure (nothing moved) and unsafe to claim without an escaping/corpus study (the recorded CSS path throws `querySelectorAll` on Tailwind arbitrary-value sites).

## 4. WebGL / Pointer regression protection

Re-run with the fixed build (the CRR matrix, final gate):

| Check | Result | Evidence |
|---|---|---|
| WebGL recording (armed) | **PASS** — dump `yes`, 78k+ calls, 315+ pointers | `research/crr-2026-12/T5-webgl-time/` |
| Replay in the artifact | **PASS** — `__suidReplayFrames` climbing (362→583), `__suidReplayError` null, fallback hidden | same |
| Pointer-dependent replay (code-preserved path) | **PASS** — pointer model non-empty and tracking | `T6-webgl-pointer/` |
| Pointer-dependent replay (replay-only path) | **PASS** — pointer model non-empty, `cur` follows the mouse | `T6b-webgl-replay-pointer/` |
| Canvas extraction root | **PASS** — `canvas-c2d-*` artifact (the canvas, not the body) | `T4-canvas2d/` |
| Frozen-animation pointer control | **PASS** — same position 0.00%, different position 89.21% | `T6b-pointer-visual/` |

**No regression from the Job-Manager fixes.** (WebGL-**in-iframe** remains a distinct, separately-tracked capability — not exercised here, per the task constraint.)

## 5. Chrome verification (158.0.8127.107 CfT, Linux x64, isolated profile)

**CHROME-PARITY.md** — the honest state:

- **PASS on the primary queue path:** CH1 regular DOM, CH2 transparent overlay, CH4 same-origin iframe — each with a new operation id, the artifact written from the job record, opened via `file://` and marker-verified.
- **NOT TESTED:** CH3 (child), CH5 (srcdoc), CH6 (SPA) — the automated flow is blocked by a precisely-diagnosed harness/environment issue: the MV3 service worker does not respond to messages in the detached CDP-driven setup on this machine (the extension itself loads; the popup context is healthy; the id is deterministic from the path). The historical Chrome verification (CfT 159, Windows, Playwright) exercised the same contract successfully — the gap is environment-specific, not a product divergence.
- Chrome-specific findings: stable Chrome 158 ignores `--load-extension` (Chrome for Testing honors it); the unpacked id is deterministic (SHA-256 of the path → a–p); a stale browser on a fixed DevTools port silently answers a new run's CDP calls (fixed with a per-run port); the detached harness environment lacks `DISPLAY` (fixed by explicit env).

## 6. Remaining limitations (explicit)

1. **SPA re-render target loss** — a page that genuinely replaces the selected node between click and execution would still fail (NOT PROVEN for that scenario; the observed Horizon Bloom failure was the dispatch race — fixed). Mitigation = new development (re-selection prompt or guarded re-identification with its safety study).
2. **Covered components** — a real click extracts the topmost layer (correct semantics); an ancestor/descendant selection UI would be new development.
3. **Cross-origin iframes** — unsupported (no permission).
4. **Remote font bytes** — not embedded.
5. **Chrome cases CH3/CH5/CH6** — NOT TESTED (harness blocker; see §5).
6. **Firefox preview** — scripts still cannot execute in the sandboxed preview (CSP, unchanged); the download is the supported independent-execution route.

## 7. Commits and change control

- This task made **no production code changes and no commits**. The verified fixes live in the working tree (§0) and are exactly the approved Workstream B/C changes + the frameId-0 dispatch completion; the research artifacts are separate.
- **Required before merge:** review + commit of the working tree (the fixes + tests), then this evidence as the release gate. Awaiting approval — no merge, no version bump, no release (per the constraints).

## 8. Reproduce

```bash
# primary-path core cases (Firefox)
node scripts/core-recovery-verify.mjs
# the full matrix (13 cases incl. WebGL/pointer/canvas/iframe/Pro)
node scripts/crr-matrix.mjs
# frozen-animation pointer control
node scripts/replay-pointer-visual.mjs
# the real-page SPA identity probe
node scripts/spa-identity-probe.mjs
# Chrome (Chrome for Testing 158 + isolated profile)
node scripts/chrome-core-verify.mjs
# unit regression gate
node --test tests/*.test.js   # 80/80
```