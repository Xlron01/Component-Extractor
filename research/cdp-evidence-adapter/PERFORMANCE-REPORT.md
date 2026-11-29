# WP-CDP-09 — Performance and Storage

## Real Chrome cycle (evidence/chrome-cdp-results.json)

| Case | Full cycle ms | Events | UI evidence summary bytes |
|---|---:|---:|---:|
| dom-disabled | 4682 | 0 | 312 |
| dom-denied | 5577 | 0 | 312 |
| ws-enabled | 5621 | 49 | 466 |
| sw-enabled | 5575 | 47 | 476 |
| spa-enabled | 5542 | 51 | 462 |
| reactbits-enabled | 5525 | 114 | 487 |
| ws-cancelled | 5562 | 3 | 419 |

The ~0.9 s difference between disabled and enabled includes the explicit confirmation,
permission request, CDP attach/domain enable and detach. This is a one-time optional cost.
Event processing itself added no measurable delay beyond the bounded normalization loop.

## Bounded storage

- Adapter buffer: **300 events maximum**; additional events increment `counts.truncated`
  and are discarded (unit test verified 25 truncated after 325 events).
- Compact evidence-store entry: status/categories/counts only (312–487 B in UI summary).
- Full `evidenceItems` stay in the result object; each item is metadata-only, roughly
  ~200–300 B, so a saturated capture is bounded around ~60–90 KB per extraction.
- State is cleared after `take()`/`cancel()`; multi-tab test confirmed no leakage.

## Compare with research baseline

Research CDP log on reactbits was 191.8 KB for 113 raw events. Production adapter retains
only normalized fields, so storage is substantially smaller while preserving categories,
counts, identifiers and sanitized endpoints.

## Not measured

JS heap, CPU profiling and frame-time impact were not measured for the adapter itself. Earlier
replay-phase measurements (7–10 MB heap) remain the relevant bound for extracted artifacts.
