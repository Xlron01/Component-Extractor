# FINAL ACCEPTANCE — Smart UI Decompiler 1.0.0

## Decision
**ACCEPT WITH LIMITATIONS.** Core workflow and all supported capabilities verified; WebGL iframe recovery remains explicitly unsupported; real Chrome toolbar-popup invocation was NOT TESTED by automation (packaged extension popup was exercised from its extension origin).

## 0. Frozen baseline verification (independently checked)
- Branch: `main`
- Reported HEAD verified: `0134338fc84b12ccaafdb040133ed8a87bae47eb`
- Working tree: clean
- Diff vs `bfaf32e438fa2dad9b4842dd44ac00a5add9296a` at start: only `research/wp-webgl-iframe/ATTEMPT-REPORT.md`
- WebGL iframe attempt: rejected; implementation not reintroduced
- No push performed
- Source commit containing the one narrow release-blocking fix below: `bb3aba006ae0606c5f955238cd0d94fa297d280f` (see actual git log for full hash)

## 1. Repository integrity
Production diff vs `bfaf32e` after acceptance fix:
- `background.js` — forward popup tab URL into the optional observability adapter
- `background/observability.js` — fail closed when no trusted tab origin can be derived
- `tests/cdp-adapter.test.js` — two regression tests for the above
- `README.md` — corrected Load unpacked instructions
- `RELEASE-NOTES.md` — release documentation
- `research/final-acceptance/**` — evidence and reports

No abandoned iframe markers (`allFrames`, `matchOriginAsFallback`, `srcdocWithRecorder`, `webglRecorderArmed`, `frameIdentity`, `iframeRecovery`, `webgl-frame-bootstrap`) remain in production files. No research/test files, dev HTML fixtures, `tests/`, `.git`, `package.json`, local paths, secrets, or generated artifacts are in the packaged artifact.

## 2. Manifest and permission audit
| Permission / entry | Value | Why | Mandatory? |
|---|---|---|---|
| `manifest_version` | 3 | Chrome MV3 | yes |
| name / version | Smart UI Decompiler / 1.0.0 | identity | yes |
| `activeTab` | granted | inspect current tab on user action | yes |
| `scripting` | granted | inject inspector/extractor/recorder into frames | yes |
| `storage` | granted | last result + evidence + arming flags | yes |
| `debugger` | optional | CDP evidence adapter only | no |
| `host_permissions` | `<all_urls>` | extract from any page user inspects | yes |
| background | `background.js` (service worker) | message routing, canvas capture, asset fetch | yes |
| popup | `popup/index.html` | toolbar UI | yes |
| content scripts | none declarative | runtime injection via `scripting` | n/a |
| `web_accessible_resources` | none | no page-facing resources | n/a |
| CSP | MV3 default | no inline remote popup resources | yes |
| popup external resources | none | local `style.css`, `main.js` only | yes |

Debugger: requested only after `obsBtn` click + `confirm()` in `popup/main.js`; adapter checks `chrome.permissions.contains` and never calls `permissions.request`; ordinary extraction never touches debugger; denial/failure remains fail-open (`takeObservability` resolves with Disabled/Failed and extraction status unchanged).

## 3. Build and distribution artifact
Build command (PowerShell):
```
$src="...\component-extractor-dev"
$dist="...\component-extractor-release\smart-ui-decompiler-1.0.0"
$zip="...\component-extractor-release\smart-ui-decompiler-1.0.0.zip"
# copy manifest.json, background.js, background/observability.js,
# content/{extractor.js,inspector.css,inspector.js,intelligence-core.js,
#         intelligence.js,pointer-response.js,webgl-recorder.js},
# popup/{index.html,main.js,style.css}
Compress-Archive -Path "$dist\*" -DestinationPath $zip -CompressionLevel Optimal
```
Result: success, no warnings. 13 files, 49,814 bytes.
SHA-256: `498ECC1572E00D0B2FFEF08E129F63FDBB95B5DBC631CE32CE14665992A76755`.
All packaged file hashes match source at production fix commit. Manifest and popup references resolve. No dev server / local filesystem dependency. Artifact loads independently of the development repo path.

## 4. Real Chrome installation and workflow
- Clean profile per case; packaged folder loaded with `--load-extension`.
- Extension ID in test profile: `ifhaiaheggjnjkandcjonlabhibhifkp`.
- Browser: Chrome for Testing `159.0.8154.6`; OS `win32 10.0.26100`; Node `v24.11.1`.
- Loaded packaged extension, opened representative pages (`comparison-slider`, `chroma-current`), ran extraction from the extension-origin popup, read result/diagnostics, saved `runs/packaged-*.html` and screenshots.
- Packaged comparison-slider: `DomCssExtraction`, badge Partial, no errors.
- Packaged chroma-current: `IframeRecovery`, badge Static, markers `{generic:false, frozen:true}` — WebGL iframe limitation explicit.
- Packaged CSS/shadow page: `DomCssExtraction`, `cssInfo.animation.names=["pop"]`, 1 shadow root, slot assigned, rendered animation `running`, scoped color `rgb(200,20,40)`, keyframes present, 0 page errors.
- **NOT TESTED:** real toolbar icon click. The packaged popup was exercised at `chrome-extension://<id>/popup/index.html` with the real packaged extension loaded; OS-level UIA automation could not reliably identify/invoke the toolbar action icon in this environment. This is an evidence gap, not a claimed pass.

## 5. Capability acceptance matrix
| Capability | Status | Evidence |
|---|---|---|
| DOM/CSS, nested, CSS vars, scoped styles | Verified | intel13 comparison-slider/staggered-text; packaged extension; CSS/shadow harness |
| CSS animation shorthand/longhand, multiple, keyframes, vars | Verified | `acceptance-css-shadow.txt`, `acceptance-final-output.txt` |
| Missing keyframes | Verified (honest limitation) | negative case: `missing-keyframes:noSuchKeyframe` |
| Open / nested Shadow DOM, slots, scoped styles | Verified | `acceptance-final-output.txt`: nestedCount=1, slot assigned, colors preserved |
| Closed Shadow Root | Verified unsupported | negative case: no rendered secret; no false recovery claim |
| Static Canvas fallback | Verified | chrome-e2e star-burst unarmed → StaticCanvasRecovery |
| Generic WebGL replay | Verified | chrome-e2e star-burst/liquid-swap; pointer harness; runtime frames |
| Depth Image recipe | Verified | intel13 + chrome-e2e depth-image → SpecializedLiveRecipe |
| Pointer Response Recovery | Verified | pointer_e2e glass-reveal → PointerResponseRecovery, Calibration Verified; chrome-pointer artifact imageChanged=true, frames=195 |
| Generic replay interaction honesty | Verified | status remains `NotRecovered`/Partial unless new pointer input changes uniform/frame |
| iframe supported/static | Verified | intel13 chroma-current → IframeRecovery; packaged artifact static marker |
| WebGL inside iframe | Unsupported | `research/wp-webgl-iframe/ATTEMPT-REPORT.md`; never claimed replay |
| comparison-slider | Verified | intel13 + packaged extension |
| normal page without canvas | Verified | stability_acceptance.js local HTTP page |
| multiple candidate components | Verified | stability_acceptance.js: two divs isolated correctly |

## 6. Result and diagnostics integrity
- `evidence.strategyToExecution` reports `selected`, `executed` (processor trace), `applied` and `failed` separately. Packaged extension evidence confirmed this.
- Status vocabulary keeps Verified, Partial, Static, Failed, Unknown, Not Tested and Requires Reload distinct (unit tests).
- Static fallback is visible via `markers.frozen` / `staticFallback`; replay failure reveals fallback and records `ReplayFailure`.
- Generic replay never claims Verified interaction without new pointer evidence.
- Observability evidence is additive metadata (`browserObservability`) and cannot change status (`takeObservability` fail-open).

## 7. Offline independence
CSS/shadow harness blocked all non-`data:`/`file:` requests: 0 blocked attempts required, 0 JS errors. Reopened serialized artifacts ran animations (3 running animations across 2 elements), showed shadow roots/slots, and replay artifacts ran without original-site connection. Some extracted outputs retain optional external CDN references (Tailwind/Unicorn); tested behavior did not require them, and they remain documented external dependencies.

## 8. Regression and stability
Commands and results (logs in `research/final-acceptance/evidence/`):
```
node --test tests/intelligence.test.js tests/cdp-adapter.test.js   # 26 pass, 0 fail
node intel_test.js                                                # 13/13 expected strategies
node pointer_e2e.js                                               # 6/6, 0 errors
node chrome_e2e.js                                                # 4/4, 0 errors
node chrome_pointer_e2e.js                                        # PointerResponseRecovery, artifact changed
node final-css-shadow/harness.js                                  # 6/6, 0 errors, 0 blocked
node final-css-shadow/final_output_check.js                       # 6 artifacts verified
node final-css-shadow/extension_css_shadow_check.js               # extension-origin popup, 0 errors
node final-css-shadow/stability_acceptance.js                     # 5 repeated + 2 cross-tab runs
```
Stability: identical strategy/HTML bytes across 5 repeats, pointer model reset to `[]`, evidence count increased 1..5 (under cap 30), no page errors, cross-tab isolation confirmed (each page's extracted HTML contained only its own component). During the narrow privacy fix, two new unit tests initially failed because the mock reset `getTargets`; the mock was corrected and the final 26/26 suite passed. No implementation regression.

## 9. Security and privacy sanity check
- No High/Critical findings.
- **Fixed (release-blocking):** CDP service-worker metadata could include workers from unrelated tabs when no origin was derivable. Now background forwards popup `tabUrl` and adapter fails closed; covered by 2 new tests.
- Low findings documented in `RELEASE-NOTES.md`: URL path secrets not redacted, extraction result storage keeps full source URL and last 30 operations with no expiry, CDP `state.errors` unbounded within a session, page-controlled asset fetch target unvalidated.
- Observability caps events at 300 with truncation count, redacts query values, stores no bodies/cookies/tokens/message text, and performs no network sends.
- Ordinary extraction may fetch page-controlled images/Unicorn scene JSON and inject optional CDN scripts; no extraction payload is sent to those services.
- No localhost/dev-server/local-filesystem dependency in shipped runtime files.

## 10. Known limitations
WebGL iframe recovery unsupported (including `chroma-current`); closed shadow roots; cross-origin inaccessible documents; optional CDN dependencies; path-carried secrets in observability metadata; count-only evidence retention; real toolbar popup click NOT TESTED; service-worker lifecycle not stress-tested beyond normal E2E sessions.

## 11. Final classification
- Verified: core extraction, DOM/CSS, CSS animation, open/nested Shadow DOM, supported canvas/WebGL replay, pointer recovery, static fallbacks, packaged artifact, offline behavior.
- Partially verified: real Chrome toolbar popup (extension-origin popup verified; toolbar click NOT TESTED).
- Not tested: real toolbar click automation, store publication, long-duration service-worker stress.
- Unsupported: WebGL inside iframe.
- Failed: bounded WebGL iframe attempt (documented, reverted).

Release-critical checks pass; remaining items are explicitly documented non-blocking limitations. **Decision: ACCEPT WITH LIMITATIONS.** No push or publication performed.
