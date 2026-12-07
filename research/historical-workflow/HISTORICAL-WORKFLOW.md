# HISTORICAL-WORKFLOW — كيف كنا نفحص المواقع ونصل إلى عناصرها

**Scope:** recovery of the *actual* previous workflow from evidence (git, docs, code), not a training-system hypothesis.
**Method:** 63 commits / 4 branches inspected; historical builds extracted with `git archive`; historical and current builds re-executed side by side (Phase 4).
**Honest limitation up front:** the Chrome-era E2E harness itself (`site-inspect/intel_test.js`, `site-inspect/chrome_e2e.js`) is **NOT in git and NOT on disk** — it lived outside the repository. Everything below is reconstructed from the code history + the reports it produced, and each claim is labeled with its evidence.

---

## The workflow, end to end (as documented and as preserved in code)

### Step 1 — Site inspection & technology discovery
- **Mechanism:** the harness opened the real site, opened the real popup, clicked the real buttons (documented in `research/operational-verification/CHROME-E2E.md`: "Open site → open popup page → click Arm WebGL Capture → wait for reload → click Inspect Element → click the component").
- **Production code behind it:** `popup/main.js` buttons → `background.js` message handlers.
- **Evidence:** `research/operational-verification/CHROME-E2E.md`, `E2E-SCENARIO-MATRIX.md`.
- **Still works?** YES (same message contract; re-executed in Phase 4).
- **Manual or automatic?** Manual clicks by a human in production; automated clicks by the (now-lost) harness in research.

### Step 2 — Arming the recorder (WebGL components only)
- **Mechanism:** popup `Arm WebGL Capture` → `armWebGLRecorder` → background **unregisters/re-registers** a `document_start` MAIN-world content script and **reloads the tab**.
- **Code:** `background.js` (arm handler), `content/webgl-recorder.js` (MAIN-world prototype patching), `content/recorder-gate.js` (Firefox-only static-registration gate).
- **Evidence:** `research/extraction-intelligence/CURRENT-ARCHITECTURE.md` §1; commit `0581152`.
- **Still works?** YES (proven this session on real Firefox 161).
- **Manual or automatic?** Manual user action (explicit arming — a privacy boundary, preserved today).

### Step 3 — Inspector activation
- **Mechanism:** popup `Inspect Element` → `injectAndToggle` → background injects the content scripts into **all frames**, then toggles the main frame.
- **Code:** `background.js` (`injectAndToggle`), `content/inspector.js` (`toggleInspector` → register mouseover/click capture listeners, crosshair cursor).
- **Evidence:** `CURRENT-ARCHITECTURE.md` §2; earliest inspector `d36b2f8` has the same toggle.
- **Still works?** YES.
- **Manual or automatic?** Manual click.

### Step 4 — Reaching the real element despite covering layers (the overlay bypass)
Three independent mechanisms, all present from the earliest inspected commit through today:

1. **Shield drilling** — `getTargetElement` (`content/inspector.js`) walks `document.elementsFromPoint` top-first and **skips empty, transparent, childless elements** ("shields") and extension overlays, returning the first element that carries content.
   - Evidence: identical code at `d36b2f8` (comment: "drills through transparent overlays"), `6be159a`, and today.
   - Still works? YES — this session's CRR matrix click-targeting relies on the same stack.
2. **Clip-path overlay promotion** — `resolveIntentTarget` (`content/extractor.js`) climbs one level when the clicked element is a clip-path/absolute-inset-0 overlay **and** the parent owns ≥2 images (the image-comparison-slider case).
   - Evidence: byte-identical at `0581152:1212-1222` and today (`content/extractor.js:1519`); the historical case is documented as `comparison-slider` in `E2E-SCENARIO-MATRIX.md`.
   - Still works? YES (verified by diff).
3. **Hidden-background iframe recovery** — `SplineProcessor` (`content/extractor.js`) finds an iframe with a **negative computed z-index** under a logical wrapper and extracts the background from it.
   - Evidence: `0581152` → today (`content/extractor.js:299-330`); documented as decision D7 in `CURRENT-ARCHITECTURE.md`.

### Step 5 — Reaching children / selecting the desired element
- **Mechanism A (descend into frames):** `handleClick` routes iframes specially — **srcdoc** iframes are materialized into a hidden iframe and re-extracted from their body; **same-origin** iframes are read from `contentDocument.body`.
  - Evidence: `Case 1: srcdoc` / `Case 2: same-origin` in `content/inspector.js` at `6be159a` (1.1.0) and today.
- **Mechanism B (climb to the logical component):** `findLogicalComponent` (`content/extractor.js`) climbs to ancestors whose class matches wrapper/container/component/section/hero (or structural tags), stopping at editor shells.
  - Evidence: `content/extractor.js:69` today; same function at `6be159a:69`.
- **Mechanism C (precise click):** the real mouse click plus the shield walk — the deepest *content* element wins.
- **Still works?** YES for A/B/C (Phase 4 re-executed the iframe case on both builds).

### Step 6 — Extraction
- **Mechanism:** `runExtraction` → the intelligence orchestrator (`content/intelligence.js`) → detection → planner → the processor pipeline in `content/extractor.js` (RelativePath → ImageAsset → Tailwind → Unicorn → StyleFlattening → WebGL recipe/live → GenericRecorder → CanvasFreeze) with a per-processor trace.
- **Evidence:** `CURRENT-ARCHITECTURE.md` §4-7; commit `93c000f` (modular pipeline), `fbb48d9` (intelligence layer).
- **Still works?** YES (the CRR matrix extracts DOM/CSS/shadow/JS/canvas/WebGL/iframe components today).

### Step 7 — Validation & result
- **Mechanism (historical, Chrome era):** at the architecture-audit baseline (`0581152`) there was **no validation** — the result was `{html, css:'', mode}`. Validation (runtime probe, capability statuses) arrived with the intelligence layer (`fbb48d9`) and pointer recovery (`5078e07`).
- **Evidence:** `CURRENT-ARCHITECTURE.md` §8-10 ("Validation — none").
- **Still works?** YES (stronger than the historical baseline).

### Step 8 — Output consumption
- **Mechanism (historical):** `finishExtraction` stores `extractedData` in `chrome.storage.local` and shows a toast; the popup displays it. The job-manager flow (queue) stores the job and opens the workspace; the download produces the standalone file.
- **Evidence:** `content/inspector.js` (`finishExtraction`), `background/job-manager.js`.
- **Still works?** YES (both flows re-executed in Phase 4).

## The two flows that have co-existed since 1.1.0 (commit `6be159a`)

| Flow | Entry | Target handling | Today's popup |
|---|---|---|---|
| **Legacy toggle** | popup `Inspect Element` → `injectAndToggle` (`queueMode:false`) → `handleClick` with **iframe Case 1/2 + `resolveIntentTarget`** | the click handler itself resolves iframes | still present in `background.js`, not the primary button |
| **Queued job** | popup `Select Component` → `suidSelectComponent` (`queueMode:true`) → enqueue → `suidRunJob` → `runQueuedJob` → `runExtraction(target)` | **no iframe resolution in the queued path** (until this session's fix) | **the primary path today** |

**This distinction is the heart of the regression story** (see `REGRESSION-ANALYSIS.md`): the historical, documented iframe successes were produced by the **legacy toggle** flow (the harness clicked `Inspect Element`), while the product's primary flow migrated to the queue path — which silently lost the iframe handling.