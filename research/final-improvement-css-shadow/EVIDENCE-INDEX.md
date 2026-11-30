# Evidence Index — Final Verification

## Repository docs
- `IMPLEMENTATION-REPORT.md` — exact production integration points.
- `TEST-RESULTS.md` — commands, counts, per-case table, failure output.
- `BROWSER-EVIDENCE.md` — serialized-output verification.
- `LIMITATIONS.md` — explicit unsupported/partial cases.
- `unit-tests.txt` — raw `node --test` output (24/24 pass).

## Harnesses and raw evidence (outside repo)
Path prefix: `C:\Users\ahmed\AppData\Local\Temp\opencode\site-inspect\`
- `intel_test.js` → `intel/results.json`, `intel/*.html`
- `pointer_e2e.js` → `pointer-integration/results.json`
- `chrome_e2e.js` → `chrome-e2e/results.json`
- `chrome_pointer_e2e.js` → `chrome-pointer/results.json`, `before.png`, `after.png`
- `final-css-shadow/harness.js` → `final-css-shadow/runs/harness-results.json`, `*.html`, `*.png`
- `final-css-shadow/final_output_check.js` → `final-css-shadow/final-output-check.txt`
- `final-css-shadow/extension_css_shadow_check.js` → `final-css-shadow/runs/extension-css-shadow.json`, `extension-css-shadow.html`
- Logs for every run: `final-css-shadow/final-*.txt` and `final-css-shadow/extra-*.txt`

## Baseline
- `research/extraction-capability-assessment/evidence/css-shadow-gap.json` — pre-change `hasKeyframes:false`, `hasAnimationProperty:false`, `hasShadowContent:false`.

## Reproduce
```
cd component-extractor-dev
node --test tests/intelligence.test.js tests/cdp-adapter.test.js

cd ../site-inspect
node intel_test.js
node pointer_e2e.js
node chrome_e2e.js
node chrome_pointer_e2e.js

cd final-css-shadow
node harness.js
node final_output_check.js
node extension_css_shadow_check.js
```
