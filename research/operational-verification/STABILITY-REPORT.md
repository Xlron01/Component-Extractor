# WP-OV-06 — Stability & Repeatability

Script: `site-inspect/stability_test.js`; evidence: `site-inspect/stability.json`.

## Repeated extraction of the same element (3 runs)

| Run | Strategy | Actual mode | Status | Applied processors | Temp probes left |
|---|---|---|---|---|---|
| 1 | `SpecializedLiveRecipe` | StaticFrame | Static | Tailwind, Flattening, CanvasFreeze | 0 |
| 2 | `SpecializedLiveRecipe` | StaticFrame | Static | Tailwind, Flattening, CanvasFreeze | 0 |
| 3 | `SpecializedLiveRecipe` | StaticFrame | Static | Tailwind, Flattening, CanvasFreeze | 0 |

In this test the recipe image input was intentionally not mocked, so the recipe was
selected but not applied and the static fallback ran consistently. Strategy, status and
trace were identical across runs. Raw HTML byte length varied (531150 / 512770 / 517886)
because the existing `StyleFlatteningProcessor` generates random `data-suid` IDs; the
behavioural result did not vary. This is a pre-existing engine detail, not changed here.

## Temporary resources

- Runtime probe iframe (`aria-hidden="true"`) was removed in all runs: `tempProbes=0`.
- Inspector deactivation after extraction was verified in real Chrome
  (`inspectorCleaned=true`).

## Evidence store

`storeEvidence` keeps `chrome.storage.local['extractionEvidence']` limited to the last 30
compact records. After 37 extractions the stored length was **30** — confirmed in the
stability test. Records contain no HTML, screenshots or large payloads.

## Registration / listener hygiene (real Chrome)

- Arming twice is idempotent: background unregisters then registers the same script id;
  `getRegisteredContentScripts` returned exactly 1 in all armed cases.
- `persistAcrossSessions:false` means registration does not survive a browser restart.
- No explicit disarm UI was found; this is a UX gap, not a leak during normal use.
- No repeated recorder injections were observed after one reload.

## Limits of measurement

No new memory-profiling engine was built. Only observable resource counts (probe iframes,
registrations, storage length) and JS error logs were measured. Heap measurements from
the earlier phase (~7-8 MB) were not repeated here.
