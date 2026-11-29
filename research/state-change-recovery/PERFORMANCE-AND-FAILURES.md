# WP-SCR-08 — Performance and Failure Analysis

## Measured costs

| Metric | Value | Source |
|---|---|---|
| light-follow recording size | 2.35 MB / 32,563 calls (short capture) | `rec-lightfollow.json` |
| fraction after `startIndex` | 18,351 setup / 14,212 frame entries across 77 frames | build output |
| replay HTML size | 2.29 MB (2293 KB) | `memory.js` |
| replay JS heap | 10.3 MB | `memory.js` |
| texture uploads per frame | 0 (no `texSubImage2D` after init) | instrument analysis |
| FBO binds | 5,962 in main run; ~500-900 per phase | instrument analysis |
| draw calls | 5,954 `drawArrays` in main run | instrument analysis |
| frame-time impact | not precisely measured (no profiling engine built); replay loop sustained 48 frames in test window | `stateful_test.js` |
| reconstruction/startup | one replay build pass over 32k entries; no network; image/texture data embedded | prototype run |

CPU/GPU overhead: the replay issues the same number of draw/state calls as the recording;
no extra passes were added. Per-frame cost is dominated by re-playing ~14k entries over 77
frames. No additional GPU extensions were required; GL 1280 warnings were absent in this
prototype.

## Failure catalogue

| Failure | Observed | Impact |
|---|---|---|
| Missing texture updates | none present after init for light-follow | no state to replay from uploads |
| Incorrect object identity | not observed; ids preserved by recorder | replay maps stably |
| Out-of-order mutations | not observed in replay dispatcher | ordering preserved |
| Framebuffer mismatch | not observed in recorded calls; replay visual state did not advance | possible incomplete FBO state not identified |
| Context loss | not triggered in this phase | known from earlier phases as unrecoverable |
| Unsupported formats | not observed here | unknown for float/HDR textures |
| Incomplete recordings | `copyTex*` and `blitFramebuffer` are not hooked — GPU copies invisible | genuine blind spot |
| State leakage between components | no general state isolation for GPU texture state; only pointer model is cleared | risk for future strategy |
| Visual non-reproduction | replay screenshot static, frames advance | prototype not accepted |

## Boundaries

- No per-frame texture data for light-follow means storage is dominated by call structure,
  not pixels; for effects that do upload pixels, cost would scale with texture size.
- The prototype cannot claim frame-time parity because only coarse frame counts were
  measured; any future engine change needs a dedicated timing benchmark.
