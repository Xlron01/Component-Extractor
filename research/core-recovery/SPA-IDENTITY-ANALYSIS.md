# SPA-IDENTITY-ANALYSIS — the Horizon Bloom failure, measured precisely

**Page:** `https://pro.reactbits.dev/docs/components/horizon-bloom` · **target:** `h1` ("Horizon Bloom")
**Probe:** `scripts/spa-identity-probe.mjs` (real page, real selection flow, the node tagged with a JS property before the click, then measured through the SPA re-render window).

---

## 1. What the probe measured (before vs 6 s after the click)

| Question | Measurement | Answer |
|---|---|---|
| Does the original element get deleted and replaced? | the pre-click node was tagged (`__suidProbeIdentity`); a full-tree search for the tag after the re-render window | **NO — the original node still exists** (`originalNodeStillExists: true`) |
| Does the DOM ancestry change? | the 16-level selector path re-computed from the live h1 | **NO — identical path** (every segment matches) |
| Does the selector change? | same measurement | **NO — identical** (`h1.text-3xl.font-semibold.tracking-tight.md:text-4xl:nth-child(1)` under the same chain) |
| Does the geometry move? | rect before vs after | **NO — identical** (312,181,232×40 both) |
| Is the extension's own marker still present? | `document.querySelector('[data-suid-target-id]')` | **YES — present** |
| Does the job still fail? | the job record | **YES — `Failed: Target element no longer present in the source tab`** |

## 2. The corrected root cause (this supersedes the CRR report's SPA hypothesis)

The element, its marker and its geometry all survive — **the SPA-re-render hypothesis was wrong**. The actual failure is a **dispatch race in the Job Manager**:

- `sendMessageToTab` delivered `suidRunJob` to **every frame in the tab** when `sourceFrameId` was 0 (the main frame).
- The Horizon Bloom docs page embeds iframes; their inspectors received the job, found no `data-suid-target-id` in their **own** documents, and one of them posted `Failed: Target element no longer present` — racing the main frame's real (successful) result and winning.
- Evidence: the job failed ~11 ms after dispatch (too fast for any re-render), while the tagged node demonstrably survived; the Workstream-B "exactly-once" fix covered only `frameId > 0`, leaving frame 0 broadcasting.

**Fix applied (working tree):** the dispatch is now always frame-targeted — `chrome.tabs.sendMessage(tabId, message, { frameId })` including frame 0. Re-run of the identical probe: **`JOB: [{"status":"Completed","error":null}]`** — the same page, the same click, no other change (build SHA `5abdbe8c…`).

**Regression test:** `tests/crr-regressions.test.js` CRR-3/4 now asserts that a main-frame job is dispatched with `options.frameId === 0` (an embedded iframe's inspector must never race the real result).

## 3. Evaluation of the selector + geometry re-identification strategy

The strategy is **unnecessary for this failure mode** — the element never moved, so there is nothing to re-identify. Additionally, two concrete findings weigh against implementing it now:

1. **The recorded CSS path is not re-resolvable as-is on Tailwind sites:** the captured 16-segment path contains arbitrary-value class names (`pt-(--nav-height,60px)`, `has-data-[variant=inset]`) which make `querySelectorAll` throw (`SyntaxError: Document.querySelectorAll: 'div.w-full.flex.jus…'`). A working strategy would need per-segment CSS escaping, a fallback ladder, and uniqueness checks.
2. **Safety could not be established in scope:** proving "never selects a wrong element" requires a corpus of re-render scenarios; with the real cause being the dispatch race, the strategy would solve a problem that did not occur.

**Decision:** documented as a known-limitation *candidate* only (not implemented). The dispatch fix resolves the observed failure with one line and a regression test.

## 4. Residual, genuinely-unproven SPA risk

A page that **actually replaces** the selected node between click and execution would still fail (`Target element no longer present…`). It was not observed on the real page (the probe proves survival), and the local deterministic fixture (`spa-site.html`, 2.5 s interval) did not reproduce it because the click→dispatch window is ~10 ms. This remains a real, bounded risk for heavy-SPA pages — the honest classification is **FAIL / NOT PROVEN for that scenario**, with the mitigation being a re-selection prompt rather than silent re-identification.

## 5. Evidence

| Item | Location |
|---|---|
| The probe (before/after identity measurement) | `scripts/spa-identity-probe.mjs` |
| The pre-fix failure + post-fix success (same page, same click) | this file §2; console transcripts in the session log |
| The dispatch race fix | `background/job-manager.js` (`sendMessageToTab` — always frame-targeted) |
| The regression test | `tests/crr-regressions.test.js` CRR-3/4 |
| The corrected limitation | this file §4 (replacing the CRR report's §"SPA re-render" hypothesis) |