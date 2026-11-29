# WP-OV-05 — Result Accuracy Audit

Audited against `intel/results.json`, `chrome-e2e/results.json`, `offline-deps.json`,
`stability.json`, and the validator code (`content/intelligence-core.js:validateHtml`,
`content/intelligence.js:runtimeProbe`).

| Status / claim | What the code does | Evidence | Verdict |
|---|---|---|---|
| `Visual = Not Tested` | `validateHtml` sets it to Not Tested unless an external visual comparison is supplied; adds `manualReviewRequired` | all cases | Accurate — not upgraded to Verified |
| `Motion = Verified` | only when runtime probe observed `framesChanged` or `framesAdvanced` | armed star/liquid/grain/silk/mosaic; harness and Chrome | Accurate |
| `Motion = Static` | static canvas marker or unchanged frames | unarmed, iframe | Accurate |
| `Interaction = Not Recovered` | generic/static cases; no new-input probe | armed generic cases | Accurate — no mouse-response claim |
| `Interaction = Partial` | recipe has a pointermove handler, not driven by probe | depth-image | Accurate — not Verified |
| `Offline = Verified / Partial` | Verified only when HTML has no external URL; Partial when CDN refs exist | static scan + external blocked-network run | Partially accurate — static scan only in extension |
| `Requires Reload` | planner flag when canvas present, no log, recorder not armed | unarmed star-burst | Accurate |
| `Runtime = Verified` | probe completed without `window.onerror`/console errors/replay error | most cases | Accurate |
| `Runtime = Failed` | replay error observed | corrupted texture, GL 1281 | Accurate |
| `Unknown` | insufficient signals / CSS keyframes / canvas context | detection output | Accurate |
| `Not Applicable` | in `STATUS` vocabulary only | never emitted | Honest — not forced into results |

## Discrepancies found and resolved

1. Depth Image in real Chrome initially reported `Static` while `actualRecoveryMode=LiveRecipe`.
   Fixed in `fa60663`: component status is no longer Static for LiveRecipe/RecordedReplay.
2. Popup displayed `[object Object]` instead of the strategy id. Fixed in `fa60663`.
3. Armed star-burst selected Generic but applied only DOM/CSS in real Chrome because the
   recorder log was never dumped and `captureVisibleTab` rejected `clip`. Fixed in `fa60663`;
   re-tested and now `motion=Verified`, `GenericRecorderProcessor` applied.

## Remaining accuracy limits

- A live recipe in Chrome can still show `motion=Static` if the runtime probe's sampled
  canvas frames do not change; this is conservative, not a false Verified claim.
- Visual equality is intentionally never asserted automatically.
- `component=Partial` is used for several cases; it does not hide the capability breakdown.
