# BUGFIX-FIREFOX-PREVIEW-01 — Root Cause Report

**Verdict: the extraction identity chain is CORRECT; the capture step captured the wrong tab.** The user's "dark content that doesn't represent the component" was a screenshot of the extension's own Workspace UI, not a preview-rendering limitation.

---

## 1. User-reported behavior

- Browser: Firefox · Site: `reactbits.dev` · Component in Workspace: `div.crystalized-ball`
- Job status: Completed · Downloaded file: `div-crystalized-ball-opf15750-2.html`
- Result in both the Workspace preview and the downloaded file: **dark content that does not visually represent the selected component.**

## 2. Reproduction (exact)

Procedure (`scripts/firefox-crystalized-repro.mjs`, evidence `research/firefox-e2e/crystalized/`):
1. Install the published `firefox-v1.1.0` artifact (SHA-256 `8e5a2634…`) in Firefox 161 via a temporary add-on.
2. Open `https://reactbits.dev/animations/crystalized-ball`.
3. Start selection from the real popup, click the ball (path: `#tabs > #tabs:«rb»:content-preview > div.demo-container > div.crystalized-ball`, 926×498, canvas inside).
4. Capture the job, preview, download — with full provenance.

## 3. Selection identity — CORRECT

| Boundary | Evidence |
|---|---|
| Element at the click point | `canvas` inside `div.crystalized-ball` (rect 926×498) |
| Job component identity | `div.crystalized-ball` (workspace heading) |
| Source | `https://reactbits.dev/animations/crystalized-ball`, correct source tab |
| New operationId | `op-b72ecf4a…` / `op-217c2fae…` / `op-04358246…` — unique per run, correlated by pre-click snapshot |
| Preview payload | `previewFrame.srcdoc.length` **==** the job's stored HTML length (116,462 broken / 418,981 fixed) |
| Download file | named after the component + operation id; DOM `div.crystalized-ball`, image at natural 926×498 |

## 4. Data flow trace — where it broke

| Boundary | Broken build result | Verdict |
|---|---|---|
| A. Selection | correct element, identity, source | PASS |
| B. Extraction engine output | HTML contains a `data:image/png` "captured frame" | content WRONG |
| C. Persisted job | correct id/status/source/result | PASS (identity) |
| D. Workspace preview | receives exactly this job's HTML (`matchesHtmlLength: true`) | PASS (routing) |
| E. Download | same artifact | PASS (routing) |

## 5. The captured frame itself

Pixel analysis of the extracted `data:image/png` (broken build):
- 207 distinct colors; **98.6% of pixels in 3 nearly-identical dark colors** (`rgb(13,20,28)`, `rgb(15,24,33)`, `rgb(16,25,35)`) — a flat dark surface, no ball.

## 6. Hypotheses tested (separately)

| # | Hypothesis | Verdict | Evidence |
|---|---|---|---|
| H1 | Wrong selection (preview container / parent) | **Rejected** | identity chain correct (`div.crystalized-ball`) |
| H2 | Wrong tab/frame | **Rejected** | `sourceTabId` correct; one frame |
| H3 | Stale job reuse | **Rejected** (as a cause; the harness bug was real and fixed) | new operationId per run; preview payload length == this job |
| H4 | Extraction artifact lacks the component | **Accepted** | the artifact's image is a flat dark capture, not the ball |
| H5 | **Canvas/WebGL capture mismatch** | **ACCEPTED — ROOT CAUSE** | see §7 |
| H6 | Preview source mismatch | Rejected | `srcdoc.length == job html length` |
| H7 | Download source mismatch | Rejected | download == the job artifact |
| H8 | Firefox sandbox rendering | **Real but secondary** | data:/blob: images do not paint in the opaque-origin preview sandbox (proven separately) — it explains the empty-looking box, **not** the wrong content |

## 7. Root cause (proven)

`chrome.tabs.captureVisibleTab(windowId)` captures **the ACTIVE tab of the window** — not the source tab.

The extraction flow is: inspector click → `suidJobEnqueue` → content script immediately calls `suidOpenWorkspace` → **the Workspace tab opens and becomes the active tab** → the background's `canvasFreeze`/generic-replay capture then grabs the Workspace UI (a dark flat surface: `rgb(13,20,28)` ≈ the extension's panel color) instead of the page's canvas.

Proof (`/tmp` probe, both captures of the *same rect* with the same extension):
- Site tab active → captured frame: 2,972 distinct colors, mean RGB [34.9, 23.4, 38.4] — the real ball region.
- After the Workspace opened → captured frame: 115 distinct colors, mean [15.2, 23.0, 32.0], 74.7% one flat color `rgb(13,20,28)` — **matching the user's extracted PNG (77.9%)**.
- Fixed build → captured frame: 4,788 distinct colors, mean [36.6, 24.5, 39.7] — ASCII comparison shows the ball's silhouette and rim, structurally identical to the source region.

## 8. Fix (narrow, in the capture path only)

`background.js` → `captureCanvas` handler: before capturing, activate the **source tab** (the sender's tab), capture, then restore the previously active tab. No extraction strategy changed; no manifest change; the same code path now works whether or not the Workspace is already open.

Supporting changes (same build):
- **Workspace preview now also shows the extension-produced captured frame as a plain `<img>` outside the sandbox** (`data-suid-canvas-freeze` / `data-suid-static-fallback` rasters only; MIME restricted to png/jpeg/webp; size-bounded; SVG never). This is the platform-safe rendering path for Firefox, where opaque-origin sandboxes paint no images. Verified: `workspace_captured_frames` PASS, screenshot `workspace-with-frame.png`.
- **Harness correlation fix (mandatory)**: selection scripts snapshot operation ids before the click and wait for a NEW id fetched by its operationId — never "the last completed job" (that pattern had let multiple flows share one operationId, e.g. `op-9512dd48…` across three different pages).
- **Regression tests**: `tests/job-correlation.test.js` (5 checks: stale-job rejection, new-id acceptance, attribution, duplicate ids, raster MIME validation) — 63/63 unit tests pass.

## 9. Regression evidence

- `tests/*.test.js`: 63 pass / 0 fail.
- `web-ext lint`: 0 errors / 0 notices / 8 pre-existing warnings (shared workspace UI, identical to Chrome 1.1.0).
- Real Firefox 161: crystalized ball re-extracted → job `op-e9e93b83…` Completed, 419,661-byte HTML, captured frame visible in the Workspace, download 419,669 bytes whose rendered frame matches the source region (ASCII + 4,788-color distribution).

## 10. Remaining limitations

- **Preview inside the sandbox on Firefox still cannot paint data:/blob: images** (platform behavior; proven in isolation). The captured frame is therefore shown by the Workspace itself as a trusted raster, and `Download to view` opens the standalone file — both verified to contain the correct component.
- Non-canvas (DOM/CSS) components render fully inside the sandbox on both browsers.
- The提炼 generic WebGL **replay** remains classified by evidence only; the static captured frame is labelled as such.
- Chrome regression for the shared files (`background.js`, `workspace/*`, `content/inspector.js`) is pending on a Chrome-capable machine before merging to `main`.