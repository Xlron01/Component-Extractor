# Evidence Index

All paths are relative to the repository root. Raw evidence reused from completed phases;
no production code changed in this assessment.

## Baseline and architecture

- `research/operational-verification/BASELINE.md` — Git HEAD/steps for operational phase.
- `research/operational-verification/EXECUTION-TRACEABILITY.md` — selected vs applied processors.
- `research/cdp-evidence-adapter/CURRENT-ARCHITECTURE.md` — current production flow after CDP.
- `research/extraction-intelligence/CURRENT-ARCHITECTURE.md` — pre-CDP flow and decision points.

## Chrome end-to-end

- `research/operational-verification/evidence/` — 4-case Chrome harness and trace evidence.
- `research/pointer-recovery-integration/evidence/chrome-pointer-results.json` — real Chrome
  pointer response for depth-image and glass-reveal.
- `research/cdp-evidence-adapter/evidence/chrome-cdp-results.json` — 7 Chrome cases with
  observability disabled/denied/enabled/cancelled.
- `research/cdp-evidence-adapter/evidence/multi-tab.json` — per-tab evidence isolation.

## Harness matrices

- `site-inspect/intel/results.json` — 13-case extraction strategies and statuses.
- `site-inspect/chrome-e2e/results.json` — 4-case Chrome strategies.
- `site-inspect/pointer-integration/results.json` — 6-case pointer strategies.
- `site-inspect/browser-observability/runs/` — CDP research baseline (network/WS/SW/script).
- `site-inspect/non-webgl/runs/` — canvas visibility and banner attribution images/MAD.

## Negative results

- `research/non-webgl-investigation/FINAL-REPORT.md` — light-follow pointer effect was a
  promo-banner timing confound; hypothesis REJECT.
- `research/state-change-capture-extension/FINAL-REPORT.md` — no WebGL input-state channel;
  approach REJECT.
- `research/state-change-recovery/FINAL-FEASIBILITY.md` — stateful replay not interactive.
- `research/pointer-recovery/evidence/analysis-summary.json` — star-burst time-only,
  liquid-swap ambiguous.

## New evidence from this assessment

- `research/extraction-capability-assessment/evidence/css-shadow-gap.json` — isolated probe:
  `@keyframes` absent, animation property absent, Shadow DOM content absent, strategy
  `DomCssExtraction`, status motion `Not Tested`.

## Reproduction

```
cd site-inspect/capability-assessment
node gap_probe.js
node --test <repo>/tests/intelligence.test.js <repo>/tests/cdp-adapter.test.js
```
