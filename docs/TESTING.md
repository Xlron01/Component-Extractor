# Test Instructions — 1.1.0

Core commands (from repository root / `site-inspect` as noted):

```
node --test tests/intelligence.test.js tests/cdp-adapter.test.js tests/job-manager.test.js tests/storage.test.js tests/security.test.js
# from ../site-inspect:
node intel_test.js
node pointer_e2e.js
node chrome_e2e.js
node chrome_pointer_e2e.js
node final-css-shadow/harness.js
node final_output_check.js
node final-css-shadow/extension_css_shadow_check.js
```

Additional 1.1.0 suites live under `tests/` and are run by the same `node --test tests/*.test.js` pattern once present. Real Chrome tests load the packaged ZIP folder in a clean profile, exercise the toolbar popup and a ten-operation multi-tab queue, and save screenshots/logs under `research/release-complete/evidence/`.

Every test result is recorded as PASS, PARTIAL, FAIL, NOT TESTED or UNSUPPORTED. Failures are preserved; reruns are documented with a reason.
