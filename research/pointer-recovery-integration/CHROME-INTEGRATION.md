# WP-PRI-08 — Chrome Integration

Script: `site-inspect/chrome_pointer_e2e.js`; evidence: `evidence/chrome-pointer-results.json`
and saved `extracted.html`, `before.png`, `after.png`.

## Environment

Windows `win32 10.0.26100`, Chrome for Testing `159.0.8154.6`, unpacked extension loaded via
`--load-extension` / `--disable-extensions-except`, popup opened from
`chrome-extension://<id>/popup/index.html`.

## Full path exercised

Selection → **Arm + Calibrate Pointer** button → reload → recorder injected at
`document_start` (verified) → 8 synthetic pointer positions across the component →
**Inspect Element** → component click → extraction → popup result → artifact opened
offline → **new** pointer position (0.8, 0.75) → screenshot comparison.

## Results

| Check | Result |
|---|---|
| Recorder injected at `document_start` | true |
| Registrations after reload | 1 (no duplicates) |
| Calibration pending flag cleared | true |
| Popup strategy | `PointerResponseRecovery` |
| Popup capabilities | `motion=Verified`, `interaction=Verified`, `runtime=Verified` |
| Artifact pointer state changed on new input | true |
| Artifact image changed | true |
| Replay frames | 194 |
| External requests during artifact run | blocked / none needed |
| Inspector deactivated after extraction | true |

## Bugs found and fixed in this phase

1. Content scripts (isolated world) could not read page-world replay globals → replay now
   publishes state to `__suid_replay_state__` in the DOM; probe reads that node.
2. GL 1280 from unsupported anisotropic `texParameteri` hid the canvas in real Chrome →
   recorded as a warning, replay continues.
3. `chrome.storage.local.set` callback was not awaited → orchestrator now awaits it; harness
   mocks updated to call the callback.
4. Runtime probe needed a longer settle window for the smoothing factor (1400 ms + 900 ms).

## Scope note

The popup was driven through its real DOM handlers in a tab, not a human clicking the
browser toolbar popup; all `chrome.*` APIs and the user-visible UI were exercised.
No listener/resource leak was observed; recorder registration remains single and the
calibration flag is cleared after one extraction.
