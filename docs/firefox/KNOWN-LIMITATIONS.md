# FIREFOX-PORT-01 — Known Limitations (Firefox 1.1.0)

Same honest-status policy as Chrome: a capability is only claimed when evidence exists.

| Limitation | Classification | Detail |
|---|---|---|
| Browser Observability (CDP) | **UNSUPPORTED** | `chrome.debugger` is not implemented in Firefox. The message API reports `{status: 'Unsupported'}`; the module is not shipped. No replacement was built. |
| WebGL inside iframes | **UNSUPPORTED** (unchanged from Chrome) | Same limitation as 1.1.0; the bounded attempt report stands. |
| Closed Shadow Roots | **UNSUPPORTED** | Same as Chrome. |
| Generic WebGL replay | **to classify from evidence** | The static-recorder path is verified to hook at `document_start` on Firefox (real-browser evidence); recorded replay recovery is not claimed as input-responsive interaction. |
| Pointer Response Recovery | **to classify from evidence** | Calibration flow uses the same pointer-response module; browser-specific behavior is recorded in TEST-REPORT. |
| `file://` page targets | **UNSUPPORTED on Firefox** | `<all_urls>` does not match `file://` on Firefox (Chrome requires an explicit user toggle). Local-page extraction must use an http(s) origin. |
| ESR coverage | **NOT TESTED** unless recorded otherwise in TEST-REPORT | Only Firefox 161.0 Release was available on the verification machine. |
| Real toolbar click | **NOT TESTED** | The harness drives the popup page as a tab (the documented BiDi exception `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`); no human clicked the toolbar button. Same precedent as the Chrome 1.1.0 E2E limits. |
| Temporary install vs permanent | **PARTIAL** | `webExtension.install` accepts temporary (unsigned) add-ons on Release; permanent unsigned installs are refused. Restart evidence therefore re-installs the same build in the same profile. |
| Armed-state persistence | **PARTIAL** | `webglRecorderArmed` persists across browser restarts on Firefox (Chrome's dynamic registration is session-scoped). The flag is local-only; recording continues until overwritten by a new arming. |
| Optional CDN references in exports | **PARTIAL** | Identical to Chrome: outputs referencing Tailwind/Unicorn CDNs are reported, not claimed offline-ready. |
| Chrome parallelism / concurrent queue | **by design (concurrency 1)** | Unchanged from Chrome 1.1.0; no rate was raised without evidence. |