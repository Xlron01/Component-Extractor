# WP-EI-05 — Extraction Validation

Today there is **no** validator: `finishExtraction` stores the HTML and shows a toast
(`content/inspector.js:121-127`), and the popup renders text (`popup/main.js:12-16`).
A pipeline that ends without a thrown exception is treated as success
(`extractor.js:1037-1043`). The design below is independent of the engines.

## Validator architecture (design)

Run in a fresh page with the produced HTML, after the extracting tab is untouched:

```
produced html ──▶ sandbox page ──▶ probes ──▶ ValidationReport
                     └──▶ network gate ──▶ OfflineResult
```

Probes are capability-specific; they never ask the engine "did you succeed?".

## Capability probes

### Visual Recovery
| Check | Automatic? | Method | Verdict when it fails |
|---|---|---|---|
| Element rendered / non-empty | yes | bounding box > 0, child count, pixel variance via canvas readback or screenshot sampling | `Failed` or `NotTested` if canvas unreadable |
| Transparent / blank frame | yes | alpha histogram, unique-colour count | `Failed` |
| Missing assets | yes | `img.naturalWidth === 0`, failed resource entries, console errors, `blockedRequests` list | `Partial` |
| Visual difference from original | **semi-automatic** | compare screenshot of original region vs extracted page at same size; report a numeric diff, require **human confirmation** for "matched" | never claim `Verified` from number alone |

Current evidence: blank output was detected visually during development
(`mesh-lettering` white page before the iframe freeze fix), but no automated check
existed — this is exactly the gap the validator closes.

### Motion Recovery
| Check | Automatic? | Method |
|---|---|---|
| Frames change | yes | screenshot hashes at t1/t2/t3; `>1` distinct hash |
| Frame counter advances | yes where instrumented | `window.__suidReplayFrames` in generic replay (`extractor.js:619-631`) |
| Loop stable | semi | compare seam pixels across last/first recorded frame; WP-1 measured `star-burst` delta 12/7/13/16, others 0 |
| Static instead of live | yes | canvas present but identical hashes / no frame counter |

Evidence: WP-1 `hardening.js` and WP-4 `offline_test.js` (recorded outputs referenced in
`research/webgl-recorder/INTEGRATION.md`).

### Interaction Recovery
| Question | Automatic? | Rule |
|---|---|---|
| Did output respond to new pointer input? | yes, only if explicitly tested with synthetic events | send `pointermove` to the extracted canvas, compare frames; `Verified` only on change |
| Was input only recorded? | yes by strategy metadata | generic replay ⇒ `NotRecovered` by default (`STRATEGY-SELECTION.md`) |
| Is behaviour unsupported? | manual + failure taxonomy | `NotSupported` with reason, not `Failed` silently |

Depth Image has a real `pointermove` handler (`extractor.js:482`) and is the only case
where interaction was observed (previous phase). No other effect was tested this way.

### Offline Recovery
- Abort every non-`file:`/`data:` request; count attempts.
- Report external references found in HTML: CDN scripts (`extractor.js:213`, `286`),
  remote fonts, remote images.
- Evidence: four generic replay pages had **0 blocked requests** and no errors;
  extracted component pages still contain a Tailwind CDN tag but the WebGL replay worked
  with the network blocked.
- Verdict: `Verified` only if the component still renders and (where applicable) animates
  with zero external requests.

### Runtime Stability
- `pageerror` / `console.error`; WebGL `gl.getError()` (generic replay checks after setup
  and each frame, `extractor.js:626,631`); resource failures; `WEBGL_lose_context`
  behaviour; JS heap where measurable (WP-4: 7.2–8.0 MB).
- WP-1 showed context restore is not recovered (`restored=false`) — must be recorded as a
  limitation, not a silent pass.
- Corrupted texture test showed GL error 1281; after adding per-frame checks the static
  fallback was revealed (`__suidReplayError` set) — a **detected and reported** failure.

## Automatic vs human-in-the-loop

| Automatic | Needs human / visual comparison |
|---|---|
| Empty/transparent frame, missing asset, console/GL error, offline request count, frame hash changes, memory sample | "Looks like the original", subtle colour/layout drift, whether a particular interaction is the intended one, accessibility |

Rule: a numeric screenshot diff may raise a `suspectedVisualMismatch` flag; it can never
set `Visual = Verified` by itself.

## Validator output (separate from result schema)

```json
{
  "visual": { "status": "Verified", "checks": ["nonEmpty", "noMissingAssets"], "diff": 0.08 },
  "motion": { "status": "Verified", "framesSampled": 3, "distinctHashes": 3 },
  "interaction": { "status": "NotRecovered", "reason": "recorded-replay-only" },
  "offline": { "status": "Verified", "blockedRequests": 0 },
  "runtime": { "status": "Verified", "jsErrors": 0, "glErrors": 0 },
  "manualReviewRequired": ["visual fidelity"]
}
```

The validator must not modify the product HTML; it only observes.

## Implementation addendum (commit `fbb48d9`)

`validateHtml(html, detection, plan)` in `content/intelligence-core.js` implements the
static checks. `runtimeProbe(html)` in `content/intelligence.js` creates a hidden
`srcdoc` iframe with an injected error collector, samples two canvas data URLs ~450 ms
apart, reads `__suidReplayFrames` / `__suidReplayError`, then removes the iframe.
`mergeValidation()` upgrades `motion` to `Verified` only when a frame actually changed,
and sets `runtime=Failed` on a replay error.

Differences from the design: no automated visual comparison was implemented; visual
stays `Not Tested`. Offline remains a static URL scan (no network-blocked browser run
inside the extension). Interaction is `Partial` when a pointer handler is present, never
`Verified`, because the probe does not drive new input. See `VALIDATION-RESULTS.md`.
