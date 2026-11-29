# WP-NWS-03 — Canvas Visibility Intervention

Script: `canvas_hidden.js` (generated from `visual_compare.js`). The canvas was hidden with
`style.visibility='hidden'` **without removing it**, resizing it, changing its parent, or
reloading between conditions. Layout and all other page layers stayed identical.

## Region-wise results with canvas hidden

| Comparison | Sidebar | Topbar | Canvas-visible region | Whole page |
|---|---:|---:|---:|---:|
| same endpoint, different paths | 0 | 0.019 (240 px) | 0 (empty) | 0.002 |
| identical path repeated | 0 | 0.005 | 0 | 0.001 |
| stationary, time advances | 0 | 0.042 | 0 | 0.005 |
| different paths, equal time | 0 | 0.006 | 0 | 0.001 |

## Interpretation

- No path-dependent difference exists in the canvas region in either condition (visible or
  hidden). There is no canvas contribution to hide.
- The small topbar differences persist when the canvas is hidden, but they also occur in the
  stationary condition, so they are time-driven, not input-driven.
- Hiding the canvas did not change parent dimensions or trigger a reload; the comparison is
  valid. The non-WebGL-surface hypothesis for the **pointer-dependent** visual difference is
  therefore falsified: there is no such difference to attribute.
- The only observable non-WebGL difference is dynamic topbar content, which is independent
  of pointer input (addressed in `NON-WEBGL-ATTRIBUTION.md`).
