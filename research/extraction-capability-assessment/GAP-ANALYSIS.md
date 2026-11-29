# Gap Analysis

## Component classification (from existing evidence)

| Component | Classification | Evidence |
|---|---|---|
| depth-image | **Input Responsive** (cursor light follows new pointer) | `pointer-recovery-integration/evidence/chrome-pointer-results.json` |
| glass-reveal + calibration | **Input Responsive** (new pointer changed artifact) | same |
| glass-reveal unarmed | **Static Extracted / Animated Replay** | `intel/results.json` |
| star-burst armed | **Animated Replay** | `chrome-e2e/results.json` |
| star-burst unarmed | **Static Extracted** | same |
| liquid-swap | **Animated Replay** (uMix Ambiguous, no pointer claim) | `pointer-recovery/evidence/analysis-summary.json` |
| light-follow | **Observability Only / Unsupported** for interaction; static visual available | `non-webgl-investigation/FINAL-REPORT.md` |
| mosaic-waves | **Animated Replay** (time-only) | `intel/results.json` |
| chroma-current | **Static Extracted + Observability Only** (`FrameContextBypass`) | `operational-verification/CHROME-E2E.md` |
| mesh-lettering / glyph-lottery | **Static Extracted** (iframe) | `intel/results.json` |
| comparison-slider | **Partially Recovered** (images + clip-path, no interaction) | same |
| staggered-text / DOM-CSS page | **Static Extracted** (motion Not Tested) | same |
| CSS keyframes + Shadow DOM probe | **Static Extracted / Unsupported** (keyframes and shadow content absent) | `evidence/css-shadow-gap.json` |

## Gap 1 — CSS animation reconstruction

1. Cannot extract `@keyframes`, animation timing/easing or Shadow DOM content.
2. Evidence: gap probe output has `hasKeyframes:false`, `hasAnimationProperty:false`,
   `hasShadowContent:false`; status motion `Not Tested`.
3. Layer: **Extraction** (and Detection for CSS signals).
4. Existing engine? Yes — extend style harvesting in DOM/CSS processor; no new engine.
5. Extra evidence source? No; existing stylesheet data suffices.
6. Different technique? No.
7. Cost/complexity: low-medium.
8. Success likelihood: medium-high; risk is CSSOM cross-origin stylesheets and shorthand
   serialization. Failure mode: harvested keyframes not reproducible offline.

## Gap 2 — WebGL inside iframe

1. Cannot replay WebGL effects rendered inside iframe previews; only static frame.
2. Evidence: `chroma-current` selected IframeRecovery with `FrameContextBypass`; iframe
   cases in `intel/results.json` have `frozen=1`, generic not applied.
3. Layer: **Orchestration + Recovery** (Mode A bypasses processor pipeline).
4. Existing engine? Yes — Generic Recorder + replay builder can be reused with a frame-owned
   recording and model.
5. Extra evidence source? Need recording dump from the iframe document; recorder already
   publishes to DOM node when injected in all frames.
6. Different technique? No.
7. Cost/complexity: medium.
8. Success likelihood: medium; failure if the frame's log is unavailable or cross-origin.

## Gap 3 — State-driven / texture-feedback effects

1. Cannot recover input→state transitions for simulation effects (`light-follow`).
2. Evidence: expanded instrumentation found zero copyTex/blit/texSub/uniform-fv channels;
   non-WebGL investigation showed the apparent pointer difference was a promo-banner confound.
3. Layer: **Recovery** (and Detection of a non-observable channel).
4. Existing engine? No — current pointer inference covers numeric uniforms only.
5. Extra evidence source? Would need a new state channel recorder (explicitly out of scope).
6. Different technique? Likely yes: State-change Recording or source-level reconstruction.
7. Cost/complexity: high.
8. Success likelihood: **low** for this target; failure modes include GPU-only state and
   JS-side handlers invisible to WebGL APIs. Not top priority despite high impact.

## Not treated as priorities

- SVG and scroll effects: **Unknown**, no evidence of broad impact; do not promote to gaps.
- WebGL1 and cross-origin iframe: explicit scope limits, low evidence.
- CDP evidence: already delivered; adding more domains has no validated recovery benefit.
