# Validation Results — Implementation Phase 1

Validator is independent of the engines: `validateHtml()` (static HTML checks) +
`runtimeProbe()` (offscreen iframe) + `mergeValidation()` in `content/intelligence.js`.

## Capability outcomes across the 13 end-to-end cases

| Capability | Status seen | Basis | Claimed automatically? |
|---|---|---|---|
| Visual | `Not Tested` (all cases) | HTML non-empty check + `manualReviewRequired` | No — no visual comparison exists |
| Motion | `Verified` (armed recipe/generic), `Static` (unarmed/iframe), `Not Tested` (pure DOM text) | Runtime probe frame hash changes / static marker / no canvas | Yes, where frame change was observed |
| Interaction | `Partial` (recipe pointer handler present), `Not Recovered` (generic/static), `Not Tested` (DOM) | Marker + handler scan; no synthetic input driving proof | No |
| Offline | `Verified` when no external URL in HTML; `Partial` when CDN references exist | Static URL scan | Partially — static check only |
| Runtime | `Verified` when probe completes clean; `Failed` on replay error | Probe `window.onerror`, console.error, `__suidReplayError` | Yes |

## Specific evidence

- Armed star-burst: `runtimeProbeCompleted=true`, `runtimeFramesAdvanced=true`,
  `motion=Verified`, `runtime=Verified`, `interaction=Not Recovered`.
- Armed depth-image: `motion=Verified`, `runtime=Verified`, `interaction=Partial`
  (pointer handler found in the replay script but not driven by the probe).
- Unarmed star-burst: static marker, `motion=Static`, `interaction=Not Recovered`,
  `requiresReload=true`.
- Corrupted texture: `__suidReplayError` → `runtime=Failed`, `failureReasons=['ReplayFailure']`,
  fallback recorded, static image revealed.
- DOM/CSS cases: no canvas, `motion/interaction=Not Tested` — not silently Verified.

## Automatic vs manual

| Automatic | Manual / not performed |
|---|---|
| Empty/incomplete HTML, external URL references, replay/static markers, JS errors, GL replay error, frame changes in the probe | Visual similarity to original, subtle layout/colour drift, genuine interaction behaviour, accessibility |

## Known validator limitations

- The runtime probe uses `srcdoc` and inherits page CSP; if inline scripts are blocked it
  returns `completed:false` and capabilities stay at static-analysis values.
- Offline status is derived from HTML scanning only; no network-blocked browser run is
  performed inside the extension.
- `Not Applicable` exists in the vocabulary but was not emitted in this phase.
- Visual recovery remains `Not Tested`; this is deliberate, not an omission to hide.
