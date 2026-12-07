# WORKING-TREE-REVIEW — every uncommitted change, individually

**Scope:** the uncommitted changes on `bugfix/firefox-source-tab-capture` (HEAD `d77df94`), reviewed one by one for adoption. Research artifacts (`scripts/`, `research/`) are listed only where they support a review conclusion; they are not production changes.

---

## 1. `content/inspector.js` (+123/−46)

### 1a. `getTargetElement` — `CONTENT_ELEMENTS` never treated as shields
- **Problem it fixes:** a direct click on a canvas fell through to `document.body` (a canvas is transparent + childless + textless = the shield heuristic's exact signature). CRR T4's artifact was the whole page.
- **Why not in a prior commit:** the defect shipped with the original shield heuristic (`d36b2f8`) and only became measurable when the CRR matrix clicked a real canvas.
- **Test:** `tests/crr-regressions.test.js` CRR-1 (a canvas click keeps the CANVAS as the root) + CRR matrix T4 (`canvas-c2d-*` artifact).
- **Dependencies:** none.
- **Separable?** YES — one self-contained function; reverting only it restores the old behavior without affecting the others.

### 1b. TAB/FRAME identity split in the enqueue
- **Problem:** a selection inside a frame sent the **frame's** URL as `sourceUrl` while `sourceTabId` stayed the tab → `_validateSource` always failed with `Source tab navigated` for every frame selection.
- **Why not in a prior commit:** the queue flow shipped this way in 1.1.0 (`6be159a` — byte-identical enqueue + validation); frame selections simply never worked through it.
- **Test:** CRR-2 (the job records the TAB url, `frameUrl` recorded separately), CRR-2b (validation passes on an unchanged tab), CRR-2c (a genuine navigation still fails closed), and the Firefox core cases C4/C5 (both Completed).
- **Dependencies:** paired with 2a in `background/job-manager.js` (the background fills `sourceUrl` from the sender's tab when absent).
- **Separable?** The inspector side and the job-manager side must land together (the contract changes on both ends); each is useless alone.

### 1c. `resolveExtractionRoot` (shared iframe root resolution)
- **Problem:** the queued flow extracted the **iframe element itself** (an empty shell) — the iframe-content handling existed only in the legacy click path.
- **Why not in a prior commit:** the legacy `Case 1/Case 2` logic dates to `6be159a`; the queued path was never given it.
- **Test:** CRR matrix T8/T9 (both jobs Completed with `div-ibox` artifacts) + the Phase-4 side-by-side (historical build: queue FAIL; current: PASS with an identical artifact to the legacy flow's).
- **Dependencies:** none beyond 1b (the dispatch must reach the right frame — see 2b).
- **Separable?** YES as a unit (one new function + two call sites deduplicated).

## 2. `background/job-manager.js` (+25/−2)

### 2a. `frameUrl` recorded as evidence; `sourceUrl` falls back to the sender's tab
- **Problem it fixes:** the trusted TAB url must exist on the job even when the enqueue comes from a frame (1b's other half).
- **Test:** CRR-2 (the recorded urls), C4/C5 (the job metadata shows the tab url + the frame url separately).
- **Separable?** NO — part of the 1b contract.

### 2b. Frame-routed exactly-once dispatch
- **Problem:** `suidRunJob` was delivered to **every frame**; any frame without the target answered `Failed: Target element no longer present` and raced the real result away (proven on the real Horizon Bloom page — the h1 job failed in 11 ms while the tagged node demonstrably survived).
- **Why not in a prior commit:** the broadcast was the original 1.1.0 behavior; the "exactly-once" requirement was added in Workstream B and my first fix covered only `frameId > 0`, leaving main-frame jobs broadcasting. The gap was exposed by the Horizon Bloom analysis (this task).
- **Test:** CRR-3/4 (exactly one dispatch carrying `frameId`, including frame 0), plus the corrected SPA analysis probe (the same page now completes: `JOB: Completed`).
- **Dependencies:** none.
- **Separable?** YES (one line pair), but it is the load-bearing half of the iframe fix — landing 1b/1c without it would make frame selections dispatch-broadcast again.

## 3. `content/intelligence.js` (+28) — additive Unified Component Specification
- **Problem it fixes:** capability claims were implicit; the spec makes each fact carry `{value, source, evidence}` and forces `unknowns`/`unsupported` to be explicit.
- **Why not in a prior commit:** it is the approved Workstream-C foundation (this phase).
- **Test:** `tests/spec.test.js` (5 tests) — including the explicit guard **"a preserved script is NOT a claim of recovered behavior"** and the evidence-vocabulary check.
- **Verified claims audit (the review's specific concern):** every `verified` status in the spec traces to a *counted* fact (byte/element/URI counts from the produced artifact, recorded-call counts from the recorder, statuses returned by the runtime validator, the calibration status from the pointer response module). There is **no** code path that upgrades `inferred`/`snapshot`/`unverified` to `verified` without a new measurement; `runtimeDependencies.liveExecution` is hard-coded `unsupported`; `interactions.pointerResponseSurface` is `unsupported` unless the calibration status is exactly `Verified`. Sampled assertions: `tests/spec.test.js` ("counts recorded evidence from real data", "a preserved script is NOT a claim…").
- **Dependencies:** `content/spec.js` must be injected (both inject lists updated).
- **Separable?** YES — removing `result.spec` leaves every other behavior intact; the additive field is not consumed by the legacy popup/workspace paths.

## 4. `content/spec.js` (new, 10.2 KB)
- The pure spec module (Workstream C). UMD — runs in the content-script sandbox and in Node. No collection, no engine logic.
- **Test:** `tests/spec.test.js`.
- **Separable?** YES (delete the file + the two inject-list entries + the wiring block = zero residue).

## 5. `background.js` (±4) — spec.js added to the legacy `injectAndToggle` list
- Keeps the legacy flow's injection set identical to the queue flow's. **Separable?** YES (revert = the legacy flow simply doesn't define the spec — harmless).

---

## Verdict per change

| Change | Problem real? | Tested? | Standalone-safe? | Recommend |
|---|---|---|---|---|
| 1a canvas root | proven (CRR T4) | ✓ | ✓ | **adopt** |
| 1b/2a identity split | proven (Phase-4 + CRR C4/C5) | ✓ | with 2b | **adopt** |
| 1c root resolver | proven (T8/T9 + Phase-4) | ✓ | with 2b | **adopt** |
| 2b frame-routed dispatch | proven (Horizon Bloom race) | ✓ | with 1b/1c | **adopt** |
| 3/4 spec + wiring | approved Workstream C | ✓ | ✓ | **adopt** |
| 5 inject list | required by 3/4 | ✓ | ✓ | **adopt** |

**Nothing in the working tree was found to weaken CSP, add permissions, or alter the legacy popup/workspace behavior.** The full set is coherent (the identity contract spans 1b/2a/2b and must land together); 1a, 3/4/5 are independently separable.