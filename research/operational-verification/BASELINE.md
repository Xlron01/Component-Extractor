# Baseline — Operational Verification & Execution Traceability

Verified at the start of this phase, before any edit in this phase.

| Item | Value |
|---|---|
| Git HEAD | `9c5ac675ca224ce17870e01851da758dbbacde2f` (`9c5ac67`) |
| Working tree | clean (`git status --short` empty) |
| History | `9c5ac67 → fbb48d9 → c6e11ef → abb1a4e → 0581152` (no reset/checkout) |
| Reference commits present | `c6e11ef` baseline report, `fbb48d9` implementation, `9c5ac67` reports |
| Extraction Intelligence docs | 17 Markdown files in `research/extraction-intelligence/` (10 spec + baseline + 6 implementation reports) |
| Unit tests | `node --test tests/intelligence.test.js` → 14 passed / 0 failed |
| Prior end-to-end evidence | `site-inspect/intel/results.json` (13 cases), `results-broken.json`, HTML artifacts |

## Gap identified at baseline

`UnifiedResult.execution.processors` was derived from HTML markers, not from the actual
processor calls. A selected strategy could therefore be reported without proving which
engine processor ran. This is the Strategy-to-Execution gap addressed by WP-OV-01.

## First change in this phase

After this baseline was recorded, a small additive execution trace was committed as
`f401a61`: `extractor.js` records each processor invocation/status in
`context.processorTrace`; `intelligence.js` copies it into
`evidence.processorTrace`, `execution.processors` and `evidence.strategyToExecution`.
No engine logic was changed.
