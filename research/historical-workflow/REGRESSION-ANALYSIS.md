# REGRESSION-ANALYSIS — what changed, when, and why

**Basis:** code diffs across `d36b2f8` (first inspected) → `0581152` (Chrome architecture baseline) → `6be159a` (1.1.0 release) → `46ebd9e` (Firefox 1.2.0) → `d15b2fd` (this session's base) → current working tree, plus the Phase-4 side-by-side execution.

## 1. The iframe selection defect (found by re-execution, not by guessing)

**Symptom (current primary flow):** selecting a same-origin iframe's content fails the job with `Dispatch failed: Source tab navigated`.

**Mechanism (proven by code identity across versions):**
1. A real click *inside* an iframe is delivered to the **iframe's document**. The inspector is injected into all frames, so the **frame's** inspector handles the click and enqueues the job.
2. The enqueue (at `6be159a`, `46ebd9e`, and `d15b2fd`, byte-identical) sends `sourceUrl: location.href` — **the frame's URL** — while `sourceTabId` stays the tab's id.
3. `_validateSource` (`background/job-manager.js`, identical across those commits) compares the **tab's** URL against the job's URL → mismatch → `Source tab navigated` → the job fails.
4. Independently, `runQueuedJob` (identical across those commits) calls `runExtraction(target)` on the **iframe element itself** — the legacy `Case 1/Case 2` iframe resolution only exists in `handleClick`, which the queued path never runs.

**When introduced:** the enqueue shape and the validation exist **unchanged since 1.1.0** (`6be159a`). It is therefore not a late regression but an original limitation of the queued flow that became user-visible when the queue flow became the primary path. The 1.1.0-era documented iframe successes (`mesh-lettering`, `glyph-lottery`, `chroma-current` in `E2E-SCENARIO-MATRIX.md`) were produced through the **legacy toggle** flow.

**Phase-4 proof (same fixture, same click, two builds):**

| Flow | Build `d15b2fd` (historical base) | Current working tree (fix applied) |
|---|---|---|
| Queue (primary today) | **FAIL** — `Dispatch failed: Source tab navigated` | **PASS** — job `Completed` |
| Legacy toggle (historical) | **PASS** — `{"len":1053,"mode":"full-document","marker":true,"hasBox":true}` | **PASS** — identical `{"len":1053,…,"marker":true}` |

## 2. The canvas-click defect (found by the CRR matrix, fixed this session)

**Mechanism:** `getTargetElement`'s shield heuristic (transparent + childless + no text) also matches a plain `<canvas>` — a canvas is content, not an overlay — so a direct canvas click fell through to `document.body` and extracted the whole page (T4's artifact was `body-*.html`).
**When introduced:** with the original shield heuristic (`d36b2f8`) — a long-standing mis-classification, not a late regression.
**Fix (working tree, uncommitted):** `CONTENT_ELEMENTS` (canvas/svg/video/audio/img/iframe/picture) are never treated as shields → T4 now extracts `canvas-c2d-*.html` with the captured frame.

## 3. What did NOT regress (verified by diff, not assumed)

| Mechanism | Status across all inspected commits |
|---|---|
| Shield drilling in `getTargetElement` | identical (ignores extension overlays; same heuristic) |
| `resolveIntentTarget` clip-path promotion | byte-identical at `0581152` and today |
| `findLogicalComponent` climb | present at every inspected commit |
| Spline negative-z-index iframe recovery | present at `0581152` and today (`content/extractor.js:299`) |
| Unicorn `data-us-project` recovery | present at `0581152` and today |
| srcdoc materialization + same-origin `contentDocument` (legacy path) | present at `6be159a` and today |
| Image inlining / Tailwind / style flattening | present throughout |
| Runtime validation & capability statuses | added after the audit baseline (`fbb48d9`) — an improvement, not a regression |

## 4. Current limitations that are NOT regressions (long-standing, present since 1.1.0)

- **SPA re-render invalidates the target marker:** `assignTargetId`/`findTargetById` use the `data-suid-target-id` **DOM attribute**; a client-side re-render replaces the node and the marker is lost → `Target element no longer present in the source tab`. Reproduced this session on `pro.reactbits.dev/docs/components/horizon-bloom` (a docs SPA). The same code exists at `6be159a` — **this is the mechanism's original limitation, not a regression.**
- **Covered components cannot be clicked directly:** when every point of a component is covered by child layers, a real click extracts the topmost child. Verified on `pro.reactbits.dev` (all three landing canvases are covered). This is correct click semantics; the limitation is the absence of a "select ancestor/descendant" UI.
- **Cross-origin iframes:** explicitly unsupported (no permission exists to read them); documented, not a defect.

## 5. Changes introduced in this session (all in the working tree, none committed)

| Change | File | Nature |
|---|---|---|
| TAB/FRAME identity split (frames no longer send the tab URL; `frameUrl` is evidence-only) | `content/inspector.js`, `background/job-manager.js` | fixes §1 |
| Frame-routed, exactly-once dispatch (`{frameId}`) | `background/job-manager.js` | fixes §1 |
| Shared `resolveExtractionRoot` used by both flows (restores the historical iframe behavior in the queued path) | `content/inspector.js` | fixes §1 |
| `CONTENT_ELEMENTS` never treated as shields | `content/inspector.js` | fixes §2 |
| Unified Component Specification + additive wiring | `content/spec.js`, `content/intelligence.js`, injection lists | Workstream C (approved) |
| Six new regression tests | `tests/crr-regressions.test.js`, `tests/spec.test.js` | regression protection |

**Chrome status of these changes:** the fixes are behavior-neutral on Chrome (`window === globalThere`; the identity split only *adds* a field), but Chrome was **NOT re-executed** on this device (no Chrome/Chromium binary). Prior Chrome evidence predates these changes.