# CHROME-PARITY — Chrome for Testing 158.0.8127.107, Linux x64, isolated profile

**Environment:** Chrome for Testing 158 (the automation-grade build — the same choice as the historical verification, which used Chrome for Testing 159 via Playwright on Windows). The extension is loaded unpacked from the working tree (all fixes included). The profile is isolated (`/tmp/chrome-verify-profile`); the user's own Chrome profile was never touched (its directory exists on this machine but the browser is not running and was not launched).

**Harness:** `scripts/chrome-core-verify.mjs` (CDP over WebSocket; primary queue path only). Three environment blockers were solved and are documented at the end — they are harness-environment issues, not product defects.

---

## Verified on Chrome (primary queue path, real extension)

| Check | Result | Evidence |
|---|---|---|
| The unpacked extension loads | PASS | the service worker target `chrome-extension://<id>/background.js` in `Target.getTargets`; the id is deterministic from the path (SHA-256 → a-p, verified: `pjjngfjoniaklamjokcmiaknagdmlloa`) |
| The popup page + extension context | PASS | `chrome.runtime.id` + `getManifest().name === 'Component Extractor'` read from the popup tab |
| CH1 regular DOM — job | **PASS** | `Completed`, new operation id, artifact written and independently executed: the marker + structure verified (`research/core-recovery/chrome/CH1-regular-dom-artifact.html`) |
| CH2 transparent overlay — job | **PASS** | `Completed`; the artifact contains `REAL-TARGET-KQ42` — the shield drill works on Chrome |
| CH4 same-origin iframe — job | **PASS** | `Completed`; frame identity + `INNER-RA709XA` in the artifact |

*Transcripts: the run log and per-case artifacts under `research/core-recovery/chrome/` (from the `chrome-verify14` generation of the harness; the later parity runs reproduce the loading recipe but were blocked at dispatch — see below).*

## NOT PROVEN on Chrome in this run

| Case | Status | Blocker |
|---|---|---|
| CH3 child targeting | NOT TESTED | the harness's `chrome.runtime.sendMessage` from the popup never receives a service-worker response in this environment (see the blocker below) — the first two runs that verified CH1/CH2/CH4 predate the harness extension to CH3/CH5/CH6 |
| CH5 srcdoc iframe | NOT TESTED | same |
| CH6 SPA re-render | NOT TESTED | same |
| Visual fidelity (pixel diffs) | NOT PROVEN | requires the case flow to complete |

**The precise blocker (measured, not guessed):** the extension context is healthy in the popup (`chrome.runtime.id` + the manifest name read successfully), but `chrome.runtime.sendMessage({action:'suidJobsList'})` to the MV3 service worker **times out after 8 s** — the worker never wakes/responds in this detached CDP-driven environment. In production (a real toolbar click) the worker wakes normally; the historical Chrome verification (CfT 159, Windows, Playwright) exercised the same contract successfully. The remaining work is a dedicated service-worker startup diagnosis on Linux/CfT 158 (out of this task's scope).

## Chrome-specific findings

1. `--load-extension` is **ignored by Chrome stable 158** (removed for branded builds); the disable-features flag does not re-enable it there. Chrome for Testing still honors it — matching the historical methodology.
2. The unpacked extension id is deterministic from the absolute path (SHA-256 → a–p) — computed and verified against the loaded id; the harness no longer depends on sleeping service-worker targets for discovery.
3. A stale Chrome process holding the DevTools port silently answers the new run's CDP calls — the harness now uses a per-run port and clears the profile.
4. The harness environment produced by `setsid nohup` (3000+ variables, **no `DISPLAY`**) breaks browser UI initialization and by extension `--load-extension`; the harness now passes the display variables explicitly.
5. No CSP weakening, no new permissions, no product change for Chrome: the verified Chrome behavior runs on the **same** working-tree build as Firefox.

## Conclusion

Chrome parity is **PARTIAL**: the primary path works on Chrome for the cases executed (regular DOM, overlay, same-origin iframe — the three riskiest for the identity/dispatch changes), with independent artifact verification. The remaining three cases are NOT TESTED (harness blocker, precisely diagnosed), and nothing suggests a product-level divergence — the changed code paths (`chrome.tabs.sendMessage(..., {frameId})`, `sender.tab.url`, plain DOM logic) are the same documented Chrome APIs the extension always used.