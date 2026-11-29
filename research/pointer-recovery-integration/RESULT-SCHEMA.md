# WP-PRI-06 — Unified Result Integration (additive)

`content/intelligence-core.js` STATUS gained:
`Pointer Dependency Detected`, `Pointer Calibration Partial`,
`Pointer Calibration Verified`, `Pointer Recovery Failed`. These are capability statuses
for `status.interaction`, not a new top-level `success` flag.

## New evidence fields (additive, backward compatible)

```
evidence.pointerCalibration = {
  status, sampleCount,
  overrides: [{ name, program, comp, status, heldOutError }]
}
evidence.runtimeProbe = { pointerStateChanged, framesChanged, framesAdvanced, replayError }
capabilities.interaction.status ∈ {
  Not Tested | Not Recovered | Partial | Verified |
  Pointer Dependency Detected | Pointer Calibration Partial | Pointer Recovery Failed
}
```

## Claim rules

| Status | Only when |
|---|---|
| `Pointer Dependency Detected` | calibration found a causally supported uniform, but no new-input replay proof |
| `Pointer Calibration Partial` | calibration status `Calibration Ambiguous` |
| `Pointer Recovery Failed` | calibration failed or verified but no new-input effect observed |
| `Verified` | runtime probe observed `pointerStateChanged` **and** replay frames advanced |

A replayed mouse path is never reported as Verified interaction. The legacy
`html`, `css`, `mode` fields remain unchanged; popup still renders the HTML into the
existing `<pre>` (`popup/main.js:12-16`), and Diagnostics shows the new fields.

## Example (real Chrome run, glass-reveal)

```
strategy.selected = PointerResponseRecovery
status = { component: Partial, visual: Not Tested, motion: Verified,
           interaction: Verified, offline: Partial, runtime: Verified }
pointerCalibration.status = Calibration Verified (780 samples, 1 override)
runtimeProbe.pointerStateChanged = true, framesAdvanced = true
```
