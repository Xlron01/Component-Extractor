# WP-NWS-02 — Controlled Visual Comparison

Script: `site-inspect/non-webgl/visual_compare.js`. Raw screenshots and pixel-diff maps:
`evidence/`. Conditions: same endpoint via two paths, identical path repeat, stationary
pointer with time advancing, and horizontal vs vertical paths with equal elapsed time.
All trials used the same 1440×900 viewport, DPR 1, identical waits, hidden text cursor,
and identical page state (fresh navigation per trial).

## Region-wise results (MAD = mean absolute RGB difference)

| Comparison | Sidebar (0-280,100-900) | Topbar (0-1440,0-100) | Canvas-visible (300-1440,100-900) | Whole page |
|---|---:|---:|---:|---:|
| same endpoint, different paths | 0 | 0.098 (291 px) | **0** | 0.011 |
| identical path repeated | 0 | 0.016 (0 px) | **0** | 0.002 |
| stationary, time advances | 0 | 0.032 (320 px) | **0** | 0.004 |
| different paths, equal time | 0 | 0.079 (93 px) | **0** | 0.009 |

Diff maps show the changed pixels only in the top promo banner text and a button outline
near the top-right; the canvas-visible region is pixel-identical in every comparison.

## Interpretation

- The earlier whole-page MAD 0.243 between "different pointer paths" was **not** a canvas
  effect. Region-wise measurement localizes it to the top banner.
- The top-banner differences also appear in the **stationary** condition, so they are
  time-driven, not pointer-driven.
- Within the canvas rectangle, different pointer paths produce **zero** measured difference
  under controlled timing. This directly contradicts the premise that pointer paths cause a
  visual change in the WebGL canvas of `light-follow`.

Cursor and timing artifacts were excluded: the cursor was hidden, identical paths were
repeated, and stationary controls were measured over the same intervals.
