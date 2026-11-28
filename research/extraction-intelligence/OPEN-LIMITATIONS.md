# Open Limitations — After Extraction Intelligence Phase 1

## Capability limitations

| Limitation | Status | Evidence |
|---|---|---|
| Visual fidelity is never auto-verified | Open by design | `validateHtml` sets `visual=Not Tested` with `manualReviewRequired`; no screenshot comparison in extension |
| Genuine pointer interaction for generic replay | Not recovered | `interaction=Not Recovered` in all generic cases; only Depth Image recipe has a handler (`Partial`) |
| Pointer Uniform Inference | Deferred | Explicitly out of scope for this phase |
| State-change Recording | Deferred | Command log is fixed at capture time |
| WebGL1 engine | Not tested | Replay requests WebGL2 (`extractor.js:601`); no WebGL1 test |
| SVG dedicated engine | Not implemented | SVG nodes only travel through DOM clone |
| CSS @keyframes recovery | Not implemented | `@keyframes` not harvested by flattening; recorded as Unknown |
| Cross-origin iframe | Inaccessible | `InaccessibleIframe` reason; no recovery attempted |
| WebGL inside iframe | Static only | `chroma-current` selected IframeRecovery, generic rejected with FrameContextBypass |
| Context loss / restore | Unresolved from WP-1 | `restored=false` in hardening test |
| Loop seam in Star Burst | Known | delta 12/7/13/16 RGBA at loop point (WP-1) |
| `uResolution` after resize | Known | draws succeed but setup uniforms are stale |
| Tailwind / Unicorn CDN references | External | HTML still contains CDN tags from existing engines; WebGL replay itself needs no network |

## Tooling limitations

- The Arm→Reload flow was validated through an injected init-script harness, not a real
  Chrome extension UI with `chrome.scripting.registerContentScripts`. Real-browser test
  remains a future acceptance item.
- The runtime probe uses `srcdoc` and inherits page CSP; if inline scripts are blocked it
  returns `completed:false` and capabilities fall back to static-analysis statuses.
- Offline status comes from HTML URL scanning, not from a network-blocked browser run.
- Evidence store keeps only compact metadata (last 30 records) in `chrome.storage.local`;
  no screenshots or large payloads are persisted, and nothing is sent externally.

## Design limitations

- Detection can mark WebGL2 only when a context/shader/log signal exists. Without
  arming, the safe label is Suspected + `StaticCanvasRecovery` + `Requires Reload`.
- The planner does not evaluate multiple canvases independently yet; one plan covers the
  selected subtree. Multi-canvas per-node planning remains future work.
- `Not Applicable` exists in the status vocabulary but was never emitted in this phase.
