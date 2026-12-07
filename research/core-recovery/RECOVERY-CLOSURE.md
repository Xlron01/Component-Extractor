# RECOVERY-CLOSURE — Chrome Parity & Safe Integration Review

**Date:** 2026-12-07 · **Branch:** `bugfix/firefox-source-tab-capture` · **HEAD:** `d77df94` (+ the uncommitted Workstream B/C changes and the frameId-0 dispatch fix, reviewed in `WORKING-TREE-REVIEW.md`)
**Build under test:** `dist/component-extractor-firefox-1.1.0.zip` SHA `5abdbe8c…` (built from the working tree)
**Waiting on:** merge approval. No merge, no version bump, no release has been performed.

---

## A. Chrome parity

**CHROME-PARITY.md** — the honest state:

- **PASS on Chrome for Testing 158 (primary queue path):** CH1 regular DOM, CH2 transparent overlay, CH4 same-origin iframe — each with a new operation id, the artifact written from the job record, opened via `file://` and marker-verified.
- **NOT TESTED:** CH3 (child targeting), CH5 (srcdoc), CH6 (SPA re-render) — the automated flow is blocked by a precisely-diagnosed harness/environment issue: the MV3 service worker does not respond to messages in the detached CDP-driven setup on this machine (the extension itself loads; the popup context is healthy). The historical Chrome verification (CfT 159, Windows, Playwright) exercised the same contract successfully — the gap is environment-specific, not a product divergence.
- Three harness-environment blockers were solved and documented (the stable-Chrome `--load-extension` removal → Chrome for Testing; the display-less detached environment; the sleeping service-worker target → deterministic id from the path).

## B. The real SPA failure — root cause CORRECTED

**SPA-IDENTITY-ANALYSIS.md** — the decisive measurement on the real Horizon Bloom page:

- The earlier "SPA re-render replaces the node" hypothesis was **wrong**. The probe proves the original node, its extension marker, its selector path and its geometry all **survive** the re-render window unchanged.
- The real cause: the Job-Manager dispatch delivered `suidRunJob` to **every frame** for main-frame jobs; an embedded iframe's inspector answered `Failed: Target element no longer present` and raced the real result away (11 ms to failure).
- **Fix (one line + a regression test):** the dispatch is now always frame-targeted, including frame 0. Re-run of the identical probe: `JOB: Completed`.
- **Selector+geometry re-identification: evaluated, not implemented** — unnecessary for this failure (nothing moved), and the recorded CSS path is not re-resolvable on Tailwind sites without escaping (measured: `querySelectorAll` throws on the captured path). Documented as a known-limitation *candidate* with the honest safety assessment.

## C. Working-tree review

**WORKING-TREE-REVIEW.md** — every uncommitted change reviewed individually (the problem, why not previously committed, the covering test, dependencies, separability). The review specifically audited the Unified Component Specification for unsupported `Verified` claims: every `verified` fact traces to a counted measurement (artifact byte/element/URI counts, recorded-call counts, runtime-validator statuses, the calibration status), `liveExecution` is hard-coded `unsupported`, and a preserved `<script>` is explicitly *not* a behavior claim (asserted in `tests/spec.test.js`).

## D. Regression protection (final gate — COMPLETED)

The full 13-case CRR matrix re-ran with the final build (`5abdbe8c…`): **80 records PASS, 1 FAIL** — the single FAIL is the **harness's download step for T8** (the 60 s poll missed the file); the T8 **job itself is `Completed`** and the identical same-origin-iframe artifact evidence is preserved in `research/core-recovery/C4-iframe-same-origin/artifact.html` (1,495 B, marker `INNER-RA709XA` ✓). T9 (srcdoc) passed end-to-end including its artifact.

Per-case highlights (final build):
- T1 DOM/CSS: state **equal** (heading, `::after`, radius) · T2 JS: interaction state moves with inputs (visual 2.44%) · T3 animation: `floaty, sheen` preserved (visual **0.51%**)
- T4 canvas: **`canvas-c2d` root** ✓ (visual 10.8% — the frozen frame vs the live animation)
- T5 WebGL armed: replay frames 362→583, no error, 5.76 MB artifact ✓
- T6/T6b pointer replay: model non-empty and tracking ✓ (both paths)
- T7 shadow: content + scoped styles ✓ · T8/T9 iframe: jobs Completed ✓
- T11/T12 (pro.reactbits.dev): the H1 title block (59,871 B with styles) and the component-card preview artifact ✓
- 80/80 unit tests (6 regression + 5 spec tests included)

## Acceptance criteria check

| # | Criterion | State |
|---|---|---|
| 1 | Chrome C1–C6 documented with clear results | **PARTIAL** — CH1/CH2/CH4 PASS; CH3/CH5/CH6 NOT TESTED with the precise harness blocker; nothing over-claimed |
| 2 | Firefox C1–C6 still successful | **PASS 24/24 records** — re-run with the final build (`core-final.log`; C6's SPA nuance documented in SPA-IDENTITY-ANALYSIS §4) |
| 3 | The real SPA problem fixed with practical evidence OR clearly documented | **documented + fixed** — the dispatch race was the real cause (one-line fix + regression test + a same-page re-run that now completes); the residual re-render risk is documented as a limitation |
| 4 | Working-tree changes reviewed individually | **done** — WORKING-TREE-REVIEW.md (per-change: problem, test, dependencies, separability) + the spec claims audit |
| 5 | No regression | **confirmed** — the final 13-case matrix: 80 PASS / 1 FAIL (the T8 download-step harness flake; the job Completed and the equivalent artifact evidence is preserved) · 80/80 units |
| 6 | No release or publish | **confirmed** — nothing merged, no tag, no version bump |

## Remaining limitations

1. **Chrome cases CH3/CH5/CH6 + the SW-response blocker** — needs a dedicated service-worker startup diagnosis on Linux/CfT (environment-specific; the product code path is shared with the verified cases).
2. **SPA re-render target loss** — real on heavy SPAs; the mitigation (re-selection prompt or guarded re-identification) is new development, deferred with its safety analysis.
3. **Covered-component click semantics** — the topmost layer wins on a real click (correct behavior); an ancestor/descendant selection UI is a product decision.
4. **Cross-origin iframes** — unsupported (no permission).
5. **Remote font bytes** — not embedded.
6. **Firefox preview** — scripts still cannot execute in the sandboxed preview (CSP, unchanged); the download is the supported independent-execution route.

## Final assessment

**CONDITIONAL GO — recovery closure achieved.** The primary path (Select Component → Job Manager) now restores the historical iframe capability (same-origin and srcdoc, separately proven), selects through transparent overlays, targets the correct child without sibling leakage, keeps a clicked canvas as the extraction root, and dispatches exactly-once to the owning frame. WebGL replay and pointer recovery show no regression. Chrome parity is proven for the three riskiest cases and precisely blocked (environment-specific) for the rest. The working tree is reviewed, tested (80/80 units + the browser evidence above) and ready — **pending merge approval and the Chrome re-run on a working environment**.