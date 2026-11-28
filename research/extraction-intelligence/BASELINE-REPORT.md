# Baseline Report — Extraction Intelligence Implementation Phase 1

Recorded before any production edit in this phase.

## Repository state

| Item | Value |
|---|---|
| HEAD | `abb1a4ecbe0cbdeab706be809bb2f2cff468f507` (`abb1a4e`) |
| Working tree | clean (`git status --short` empty) |
| Production baseline | `0581152` — present in history, no reset/checkout performed |
| Recorder integration | `0581152` |
| Research commit | `06405f8` |
| Spec commit | `abb1a4e` |

History is linear and unchanged: `abb1a4e → 0581152 → 06405f8 → 7f63f74 → 59d2428`.

## Research documents present (10/10)

`CURRENT-ARCHITECTURE.md`, `DETECTION-TAXONOMY.md`, `STRATEGY-SELECTION.md`,
`VALIDATION-MODEL.md`, `RESULT-SCHEMA.md`, `FAILURE-ANALYSIS.md`,
`TEST-COVERAGE-MATRIX.md`, `UX-PROPOSAL.md`, `IMPLEMENTATION-ROADMAP.md`,
`FINAL-DECISION.md`.

## Existing tests / evidence at baseline

There is **no in-repo automated test suite** at baseline. All prior verification was
performed with an external Playwright harness in
`C:\Users\ahmed\AppData\Local\Temp\opencode\site-inspect\` (`batch_test.js`, `recorder.js`,
`build_replay.js`, `hardening.js`, `offline_test.js`, `fallback_test.js`,
`test_extension.js`). Results are summarised in:
- `research/webgl-recorder/README.md` (feasibility),
- `research/webgl-recorder/INTEGRATION.md` (WP-1…WP-4),
- `research/extraction-intelligence/TEST-COVERAGE-MATRIX.md`.

This phase will add dependency-free in-repo tests (`node --test`) for the new pure
logic, while keeping the existing harness for end-to-end regression.

## Production files at baseline

`manifest.json`, `background.js`, `content/extractor.js`, `content/inspector.js`,
`content/inspector.css`, `content/webgl-recorder.js`, `popup/index.html`,
`popup/main.js`, `popup/style.css`.

## Constraints honoured

- No destructive git operation; work continues on the current HEAD.
- No engine code is rewritten in this phase; new layers wrap existing engines.
- Known unsupported areas remain unsupported: Pointer Uniform Inference,
  State-change Recording, WebGL1 engine, dedicated SVG engine, cross-origin iframe.
