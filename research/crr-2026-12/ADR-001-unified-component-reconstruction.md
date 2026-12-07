# ADR-001 — Unified Component Reconstruction Architecture

**Status:** Accepted (CONDITIONAL GO approved) · **Date:** 2026-12-06
**Supersedes:** none · **Related:** `research/crr-2026-12/CRR-REPORT.md` (evidence base), commits `ce1c092`, `d77df94`
**Scope:** architecture adoption (Workstream A). Implementation of this ADR in production is limited to the minimal foundation described in §11 and the regression fixes in §12; nothing else is authorized.

---

## 1. Context

The CRR research (11-case controlled matrix + ablations + frozen-animation pointer control, real Firefox 161, real sites including `reactbits.dev` and `pro.reactbits.dev`) established:

- DOM/CSS/pseudo-element/Shadow-DOM/JS-interactive/asset components reconstruct with high fidelity (state-equal probes, sub-3% pixel deltas).
- Canvas/WebGL components reconstruct as independently executable artifacts **only** through the recorded-command replay path, and — for components that genuinely respond to input — the calibrated replay recovers genuine pointer-driven behavior (control: 0.00% same-position vs 89.21% different-position with the animation frozen).
- iframe extraction was regressed and has now been restored (evidence §12).

## 2. Decision principles (approved)

1. **Unified Browser Intelligence** — one detection/signal surface feeding all strategies.
2. **Unified Component Specification** — one normalized description of what is known about a component (`content/spec.js`).
3. **Evidence-based Reconstruction** — no claim without a measured source.
4. **Multi-strategy Reconstruction** — code preservation first, GL command replay second, static freeze last; the proven engines are preserved and reused, never replaced by a new monolith.
5. **Independent Verification** — every artifact is executed independently and measured.
6. **Explicit Capability and Limitation Reporting** — unknowns and unsupported items are first-class fields.

## 3. Information collection interfaces

Collection stays **where it already is**. This ADR defines no new collector; it defines the *contract* each existing collector exposes:

| Interface | Producer | Consumes | Contract |
|---|---|---|---|
| `signals(element)` | `content/intelligence.js` (`gatherSignals`) | planner | canvas count/contexts, CSS animation/transition flags, shadow nodes, recording-log presence, frame context |
| `recording node` (`__suid_webgl_recording__`) | `content/webgl-recorder.js` (MAIN world) | orchestrator, `GenericRecorderProcessor`, pointer calibration | `{log, contexts, pointers, capturedAt}`; the log is append-only, entries carry `t` and `draw` |
| `recorder dump request` (`__suid_dump_webgl__`) | orchestrator | recorder | event-based; bounded wait; absence is a signal, never an error |
| `pointer model` (`__suidPointerModel`) | `content/pointer-response.js` (`calibrate` → `toDispatcherModel`) | `buildGenericReplayScript` | only when calibration status is `Verified` |
| `raw extraction` (`window.extractElementData`) | `content/extractor.js` pipeline | orchestrator | `{html, css, mode, trace, cssInfo}` + `appliedProcessors` |
| `runtime probe` (`runtimeProbe`) | orchestrator | validator, spec | frames advanced/changed, pointer state changed, replay error, JS errors |
| `job record` | `background/job-manager.js` | spec, workspace | trusted TAB identity (`sourceTabId`, `sourceUrl`) + FRAME identity (`sourceFrameId`, `frameUrl`) |

**New interface (this ADR):** the Unified Component Specification (§4). It is a *view* over these producers, not a collector.

## 4. Unified Component Specification — ownership

- **Module:** `content/spec.js` (pure, UMD — runs in the content-script sandbox and in Node tests; no DOM access).
- **Owner:** the orchestrator (`content/intelligence.js`) builds the spec as the **last step** of every extraction; it is additive (`result.spec`), never replacing `{html, css, mode}`.
- **Schema:** `suid.spec/1` — sections: `structure`, `styles`, `assets`, `animations`, `interactions`, `runtimeDependencies`, `graphics`, `frame`, `strategy`, `verification`, plus first-class `unknowns` / `unsupported` arrays.
- **Every fact** is `{value, source, evidence}` with evidence ∈ `verified | inferred | snapshot | unverified | unsupported`.
- **Ownership rules:**
  - A preserved `<script>` proves *code carriage*, never *behavior recovery* (`interactions.calibrationStatus`/`pointerResponseSurface` carry that separately).
  - Runtime dependency values are `snapshot`, never `verified`; live re-execution is `unsupported` by architecture.
  - The spec never introduces information the producers did not supply.

## 5. Evidence provenance and confidence

- **Provenance** = the producing subsystem (`source` field) + the job's TAB/FRAME identity.
- **Confidence** = the `evidence` status, assigned by the producer's own measurement class:
  - `verified` — counted from real data (byte/element/URI counts from the produced artifact, recorded-call counts from the recorder, statuses returned by the runtime validator, the calibration status from the pointer response module).
  - `inferred` — derived from signals (detection confidence, keyframe recovery from the artifact).
  - `snapshot` — a value captured at extraction time (asset embedding state, dependency values).
  - `unverified` — collected but not independently checked.
  - `unsupported` — the source exists but the platform/build cannot provide it (cross-origin CSSOM in Firefox, live dependency execution, pointer response for a time-only component).
- Prohibited: upgrading a status without a new measurement; claiming reconstruction from collection volume.

## 6. Source-to-component correlation

- `operationId` is minted only by the background job manager; the content script snapshots job ids before the click and waits for a **new** terminal id (never "the last row").
- **TAB identity** (`sourceTabId`, `sourceUrl` — the top-level document URL, or the sender's tab URL when the caller is a frame) is validated against the live tab. **FRAME identity** (`sourceFrameId`, `frameUrl`) is evidence only and is **never** validated — this separation is the fix for the iframe regression (BUGFIX-IFRAME-IDENTITY-01).
- Downloads correlate by the operation id embedded in the filename; the workspace routes by job id. `frameUrl` is recorded, redacted, and surfaced in the spec's `frame` section.
- Exactly-once: the extraction dispatch is routed to the owning frame (`{frameId}` — **including frame 0**, fixed after the Horizon Bloom dispatch race), so only the frame holding the selected element runs the job.

## 7. Reconstruction planning and strategy selection

Unchanged from the existing planner (`content/intelligence-core.js`), confirmed correct by the matrix:

1. Specialized recipe (e.g. Depth Image live recipe) when its inputs exist.
2. Code preservation (the element's own inline scripts) — proven to beat replay for same-origin inline code (T6 vs T6b).
3. Generic WebGL recorder replay — the only path for cross-origin code (T5/T11); pointer overrides only when calibration is `Verified`.
4. Static captured frame — the honest last resort (unarmed WebGL).

The planner consumes signals only; it never re-collects. Pointer calibration is required for pointer-dependent replay and refuses time-only data.

## 8. Existing engine integration boundaries

| Boundary | Rule |
|---|---|
| `content/extractor.js` | processors only; no new processor without an ADR amendment; `CanvasFreezeProcessor` remains the honest fallback and is skipped for replay-owned canvases |
| `content/webgl-recorder.js` | MAIN-world, `document_start`, method allowlist; `getExtension` side effects are compensated by replay-time activation (BUGFIX-REPLAY-01) |
| `content/pointer-response.js` | calibration only; `toDispatcherModel` output enters the replay bundle via `window.__suidPointerModel` |
| `content/intelligence-core.js` | pure classification/planning; Node-testable |
| `content/spec.js` | new, pure, additive; the only new production module in this phase |
| `content/inspector.js` | selection + queueing; owns TAB/FRAME identity split and the extraction-root resolver |
| `background/*` | job lifecycle, storage, evidence; the only place a job is minted, validated, dispatched, or failed |

## 9. Validation and independent execution boundaries

- Independent execution = opening the downloaded artifact in its own origin (`file://`) with no extension context — the matrix's standard measurement, never the extension's preview.
- The runtime validator (`runtimeProbe`) measures the artifact in an offscreen `srcdoc` frame: frames advanced, canvas pixels changed, pointer state changed, replay error, JS errors.
- The workspace preview is **not** a fidelity signal on Firefox (CSP blocks inline scripts and image subresources in the sandboxed frame); the honest mitigation is the "Download to view" notice.
- A recorded animation is never accepted as interaction proof: the controlled measurement freezes the frame cycle and compares same-position vs different-position captures.

## 10. Chrome / Firefox compatibility boundaries

- All cross-world global lookups resolve from **both** worlds (`window.X || (typeof X !== 'undefined' ? X : null)`) with non-colliding local aliases (TDZ hazard — see commit `d77df94`). Chrome (`window === globalThis`) is unaffected.
- Firefox requires explicit float-extension activation at replay time; Chrome activates several by default. No CSP was weakened; no permission was added (`activeTab`, `scripting`, `storage` only).
- Firefox has no `chrome.debugger`; observability reports `Unsupported` honestly.
- Chrome verification of the *new* cases is NOT_TESTED on this device (no Chrome/Chromium binary); prior Chrome evidence is from Chrome for Testing 159 on a different machine and predates this session's fixes.

## 11. Minimal production foundation authorized (Workstream C)

`content/spec.js` + additive wiring in `content/intelligence.js` + injection-list entries. Unit-tested (`tests/spec.test.js`): section coverage, evidence-status vocabulary, "a preserved script is not a behavior claim", TAB/FRAME separation, empty-input shape.

## 12. Regression closure authorized (Workstream B)

| # | Defect | Fix | Protection |
|---|---|---|---|
| 1/2 | iframe extraction (`Source tab navigated`) | TAB/FRAME identity split + frame-routed exactly-once dispatch + shared extraction-root resolver (srcdoc materialization, same-origin contentDocument) | `tests/crr-regressions.test.js` (frame selection keeps the TAB url, real navigations still fail closed, dispatch frameId) |
| 3 | canvas click → body | `CONTENT_ELEMENTS` never treated as shields in `getTargetElement` | `tests/crr-regressions.test.js` CRR-1 (canvas stays the root) |
| 4 | WebGL replay / pointer recovery regression | (already fixed in `ce1c092` + `d77df94`) source invariants locked: float-extension activation, setup-runs-once, pointer-model flow | `tests/crr-regressions.test.js` CRR-5 |

## 13. Consequences

- The spec makes unknown/unsupported information explicit and machine-checkable; downstream consumers (workspace, store listing) can stop inferring capability from HTML size.
- The identity split makes frame selections first-class; cross-origin frames remain honestly unsupported (no permission requested).
- Replay remains bounded by the recorded window; capturing during an intro records an intro (documented in the CRR report).

## 14. Open items (require their own approval)

- F1: click-target semantics for arbitrary containers (deepest element wins unless a known wrapper class is hit) — product decision needed.
- Remote font bytes are not embedded — asset-completeness decision needed.
- Chrome re-verification of the new cases on a machine with Chrome.