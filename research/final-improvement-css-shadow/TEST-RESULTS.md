# Test Results — Final Verification

All runs below were executed **after** commit `2f1b28f42a9c0166449ba283d147bbed1aab71df` (HEAD at verification time). No production file was changed after the runs except the documentation commits that follow.

## Environment
- Node: `v24.11.1`
- Browser: Chrome for Testing `159.0.8154.6`
- Executable: `C:\Users\ahmed\AppData\Local\ms-playwright\chromium-1255\chrome-win64\chrome.exe`
- OS: `win32 10.0.26100`
- Playwright: from `C:\Users\ahmed\AppData\Local\Temp\opencode\site-inspect\package.json` (`playwright ^1.65.1`)

## A. Complete verification suite

### Unit tests
Command (from `component-extractor-dev`):
```
node --test tests/intelligence.test.js tests/cdp-adapter.test.js
```
Result: `tests 24`, `suites 0`, `pass 24`, `fail 0`, `cancelled 0`, `skipped 0`, `todo 0`, `duration_ms 102.93`. Exit `0`. Log: `research/final-improvement-css-shadow/unit-tests.txt`.

### 13-case regression harness (isolated script injection — not extension path)
Command (from `site-inspect`):
```
node intel_test.js
```
Result: 13/13 cases selected the expected strategy; `0` errors, `0` failures. All rows kept `{html, css, mode}`, `css === ''`, strategy priority, and diagnostics schema.

| Case | Selected strategy | Component | Motion | Interaction |
|---|---|---|---|---|
| depth-image armed | SpecializedLiveRecipe | Partial | Verified | Partial |
| star-burst armed | GenericWebGLRecorder | Partial | Verified | Partial |
| star-burst unarmed | StaticCanvasRecovery | Requires Reload | Static | Not Recovered |
| liquid-swap armed | GenericWebGLRecorder | Partial | Verified | Partial |
| glass-reveal armed | GenericWebGLRecorder | Partial | Verified | Partial |
| grain-wave armed | GenericWebGLRecorder | Partial | Verified | Partial |
| silk-waves armed | GenericWebGLRecorder | Partial | Verified | Partial |
| mosaic-waves armed | GenericWebGLRecorder | Partial | Verified | Partial |
| chroma-current armed | IframeRecovery | Static | Static | Not Recovered |
| mesh-lettering unarmed | IframeRecovery | Static | Static | Not Recovered |
| glyph-lottery unarmed | IframeRecovery | Partial | Not Tested | Not Tested |
| comparison-slider unarmed | DomCssExtraction | Partial | Not Tested | Not Tested |
| staggered-text unarmed | DomCssExtraction | Partial | Not Tested | Not Tested |

### Pointer integration (isolated)
Command: `node pointer_e2e.js` — 6/6 expected strategies; exit `0`.
- glass-reveal calibrate → PointerResponseRecovery, calibration Verified, interaction Verified
- depth-image calibrate → SpecializedLiveRecipe, calibration Verified, interaction Pointer Dependency Detected
- star-burst / liquid-swap / silk-waves calibrate → GenericWebGLRecorder (Calibration Failed expected for pointer-unrelated canvases)
- glass-reveal plain → GenericWebGLRecorder (Calibration Unsupported expected)

### Other existing harnesses
All exited `0` after supplying their documented required CLI arguments:
```
node batch_test.js
node fallback_test.js
node failure_tests.js
node offline_test.js
node pointer_fallback_test.js
node shader_test.js
node stability_test.js
node test_extension.js "https://pro.reactbits.dev/docs/components/depth-image"
node test_live.js
node test_replay.js replay-star.html rstar_verify
node run_test.js
```
`test_extension.js` and `test_replay.js` were first invoked **without** their required argv and failed with `page.goto: url: expected string, got undefined` / `ERR_FILE_NOT_FOUND ... undefined`; those were invocation errors, not implementation failures. Reruns with the required arguments passed (`hasLiveRecipe:true`, `changed:true`, `errors:[]`; replay `animated:true`, `errors:[]`). All other scripts produced no failure output.

## B/C. New-feature cases and per-case regression details

### CSS Animation & Shadow DOM harness (isolated, local HTTP + script injection)
Command (from `site-inspect/final-css-shadow`): `node harness.js` — 6/6 cases, `0` JS errors, `0` blocked external requests.

| Case | Result |
|---|---|
| animation | keyframes pulse/swing/slide present; 2 elements with 3 running animations; computed `animation-name:pulse`, `1.2s` |
| shadow | 2 open roots; scoped text/styles; nested root serialized and upgraded |
| combined | docFade copied into shadow template; 2 elements running; no external requests |
| nested | 2 roots; nested `shadowRoot` present after render; `L2` text scoped green/blue rules preserved |
| slot | `slot[name=title]` + light child assigned ("Light title"); scoped `.t` color `rgb(9,8,7)` |
| negative | closed root secret not rendered; `missing-keyframes:noSuchKeyframe` recorded; no fabrication |

Final serialized output was re-opened independently (no network) with `node final_output_check.js`: shorthand and longhand both verified (`animation: 1.2s ease-in 0.2s 3 pulse`, `animation-name: swing, slide`), multiple animations on one element verified, CSS variable `--accent` copied, keyframes present, nested roots upgraded, slots assigned, scoped colors verified.

### Production extension path
Commands (from `site-inspect`): `node chrome_e2e.js`, `node chrome_pointer_e2e.js`; and from `final-css-shadow`: `node extension_css_shadow_check.js`.
- `chrome_e2e.js`: 4/4 cases, `0` errors — depth-image → SpecializedLiveRecipe (recorder injected, registration 1); star-burst unarmed → StaticCanvasRecovery; star-burst armed → GenericWebGLRecorder; chroma-current → IframeRecovery.
- `chrome_pointer_e2e.js`: PointerResponseRecovery, badge Partial, calibration Verified, interaction Verified, artifact image changed `true`, frames `195`, `0` errors.
- `extension_css_shadow_check.js`: real MV3 extension loaded with `--load-extension`; popup Inspect click produced strategy `DomCssExtraction` and diagnostics `evidence.cssInfo` with animation names `["pop"]`, found `["pop"]`, 1 shadow root, `hasSlots:true`, no limitations. Reopened artifact: `shadowRoot` present, `slot.assignedNodes() = ["Light slot content"]`, animation playState `running`, `animation-name:pop`, scoped color `rgb(200,20,40)`, keyframes present, `0` page errors.

## Failure output
No implementation-related failures. The only failure output was the two argv-less invocations noted above; both passed when run with their documented arguments.
