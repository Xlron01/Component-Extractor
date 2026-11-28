# WP-EI-07 — Failure Analysis & Learning

Goal: classify failures so they improve future decisions **without** site-specific rules.

## Six failure families

| Family | Meaning | Observed code path / evidence |
|---|---|---|
| **1. Engine failure** | A processor ran and failed | `console.error` in pipeline (`extractor.js:1041`); image fetch warn (`extractor.js:665`); scene fetch failure (`extractor.js:286`) |
| **2. Detection failure** | Wrong or missing technology classification | Today there is no classifier; `resolveIntentTarget` heuristic (`extractor.js:1212-1222`) and Spline `z-index` rule (`extractor.js:304-323`) are the closest analogues |
| **3. Missing capture data** | Recorder was not armed, log empty, or setup calls happened before hook | `extractor.js:644-649` returns silently when the DOM node is absent; arm+reload requirement (`background.js:81-102`) |
| **4. Unsupported behaviour** | The requested capability is not implemented | Generic replay has no pointer inference; iframe Mode A never replays (`extractor.js:1238-1243`); `chroma-current` blind test |
| **5. Environment / browser limit** | Browser or GPU blocked recovery | WebGL2-only replay (`extractor.js:601`); context loss not recovered (WP-1 `restored=false`); cross-origin iframe (`inspector.js:179-181`) |
| **6. Validation failure** | Output produced but did not satisfy the capability | Static fallback revealed on GL error 1281 (actually a *correctly reported* engine failure); blank `mesh-lettering` before iframe freeze fix (visual validation gap) |

## Reason codes (extensible, technology-scoped, never site-scoped)

`UnsupportedTechnology` · `MissingRuntimeState` · `InaccessibleIframe` ·
`MissingAssets` · `ShaderCompilationFailure` · `IncompleteCapture` ·
`ReplayFailure` · `ExternalDependency` · `IncorrectTargetSelection` ·
`InsufficientEvidence` · `FrameContextBypass` · `ContextLoss` ·
`CapabilityMismatch` · `ValidationInconclusive`

## Distinguishing engine vs detection vs data vs support

```
Was a strategy selected?
 ├─ no  → detection failure (InsufficientEvidence)
 └─ yes → did it run?
     ├─ no  → missing capture data / blocked precondition (MissingRuntimeState)
     └─ yes → did it produce output?
         ├─ no  → engine failure (ReplayFailure / ShaderCompilationFailure / …)
         └─ yes → did validation pass?
             ├─ no  → validation failure, with capability name (WP-EI-05)
             └─ yes → record what each capability did NOT recover
```

Concretely: `chroma-current` is **not** an engine failure. Its "failure" to replay is
`FrameContextBypass` — the mode decision at `extractor.js:1238-1243` never calls the
pipeline. A future result must say that explicitly instead of showing a static image as
if nothing were lost.

## Recorded failures from this project (truthful status)

| Incident | Family | Reason | Resolution / residual |
|---|---|---|---|
| `mesh-lettering` white page | 6 (visual) | `MissingRuntimeState` in full-document HTML (canvas without scripts) | iframe canvas freeze + theme style added (`extractor.js:957-997`); now Static, not live |
| Canvas root `replaceWith` no-op | 1 | `IncorrectTargetSelection` (detached clone root) | wrapper + `context.clonedElement` used for output (`extractor.js:731,1098`) |
| Depth Image replay missing after targeting canvas | 1 | same root-node issue | fixed with wrapper (`extractor.js:562-571`) |
| Textures not loaded before setup | 3 | `IncompleteCapture` (closure bug in image load loop) | fixed with `Object.keys(...).forEach` (`extractor.js:606`) |
| Corrupted texture | 1→6 | `ReplayFailure`, GL 1281 | per-frame `getError()` check reveals static fallback (`extractor.js:626,631`) |
| `armWebGLRecorder` needed | 3 | `MissingRuntimeState` by design | explicit Arm + Reload UX (`popup/main.js:109-130`) |
| Context loss | 5 | `ContextLoss` | unresolved; logged as limitation |
| WebGL1 | 2/5 | `CapabilityMismatch` | Not Tested, not claimed |
| Cross-origin iframe | 5 | `InaccessibleIframe` | intentional refusal (`inspector.js:179-181`) |

## Learning without site rules

Store **aggregate** observations keyed by detection signature, not by domain:

```json
{
  "signature": ["WebGL2:Detected", "frame:none", "canvasCount:1", "recorder:absent"],
  "outcomes": { "StaticWebGLRecovery": 12, "GenericWebGLReplay": 0 },
  "warnings": ["frame-context-bypasses-generic-replay"],
  "lastUpdated": "…"
}
```

Uses: choose better defaults (e.g. prompt for Arm when a WebGL2 canvas is Detected and no
log exists), prioritise validators, and decide when to ask for a reload. Must **not**
become "if url contains X then recipe Y" — the only such rule today is legacy
(`extractor.js:513-517`) and is explicitly out of scope for the new planner.

## Non-goals in this phase

No Pointer Uniform Inference, no State-change Recorder, no per-site rules, no mutation of
existing engines. Failure analysis here is a specification for a future `EvidenceStore`.
