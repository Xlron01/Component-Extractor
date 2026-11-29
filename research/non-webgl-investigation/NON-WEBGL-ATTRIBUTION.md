# WP-NWS-04 — DOM/CSS Attribution

A reproducible difference persisted outside the canvas (topbar), so one controlled
intervention was performed. Script: `attribute_topbar.js`; evidence: `evidence/attr-diff.json`.

## Intervention

Hide the top promo banner element containing "Special pricing for Egypt…" via
`style.visibility='hidden'`, one candidate at a time, with no production change. All four
comparison conditions were repeated with identical paths and timing.

## Result

After hiding the banner, every region and every comparison had:

```
mad = 0, changedPixels = 0
```

including the previously nonzero topbar and whole-page values.

## Attribution

The only non-WebGL visual difference on `light-follow` is the dynamic text/content of the
top promotional banner (likely a countdown). It is:

- outside the canvas,
- time-driven (present in the stationary condition),
- removed by a single targeted intervention,
- **not** pointer-dependent.

No other DOM/CSS layer (transforms, filters, blend modes, opacity, masks) contributed any
measured difference. No CSS cause is claimed without this intervention.

## Conclusion for the hypothesis

The non-WebGL surface exists and is dynamic, but it does not explain a pointer-path effect.
Since the canvas region is pixel-identical across pointer paths, there is no pointer-driven
visual change for either WebGL or non-WebGL layers to account for.
