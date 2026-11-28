# WP-EI-08 — Test Matrix & Coverage

Statuses: `Tested and Passed`, `Tested and Failed`, `Partially Supported`, `Not Tested`,
`Not Applicable`. "No JS error" is **not** coverage evidence; each row names what was
actually observed.

Evidence sources: `site-inspect/batch_test.js`, `recorder.js`, `build_replay.js`,
`hardening.js`, `offline_test.js`, `fallback_test.js` (outside production code), and the
results recorded in `research/webgl-recorder/INTEGRATION.md`.

| # | Area | Case | Result | Evidence / limitation |
|---|---|---|---|---|
| 1 | DOM/CSS | `staggered-text` | Tested and Passed | `textLen=22`, standalone, 0 errors |
| 2 | DOM/CSS | `comparison-slider` (clip-path + 2 images) | Tested and Passed | `images=2`, `dataUris=2`, correct half/half render |
| 3 | SVG | dedicated SVG extraction | Not Tested | No SVG-specific code exists; DOM clone only |
| 4 | Canvas 2D | generic canvas freeze | Partially Supported | Static frame only; no 2D replay engine; `star-burst` unarmed `frozen=1` |
| 5 | WebGL2 Live | Depth Image recipe | Tested and Passed | `live=1`, pointer light follows mouse (`extractor.js:482`) |
| 6 | WebGL2 Live | Generic Replay (armed) | Tested and Passed | `star-burst` 22-24 frames, `glass-reveal` 13-17, `liquid-swap` 23 |
| 7 | WebGL2 Static | unarmed star/liquid/glass/grain | Tested and Passed (as Static) | `frozen=1`; must be labelled Static, not live |
| 8 | WebGL1 | any | Not Tested | Recorder hooks WebGL1 prototype but replay requests `webgl2` (`extractor.js:601`) |
| 9 | Specialized Recipe | recipe vs recorder armed | Tested and Passed | `depth-image`: `live=1, generic=0` |
| 10 | Generic Recorder | offline playback | Tested and Passed | 4 replay pages, 0 blocked requests, 0 errors |
| 11 | Generic Recorder | corrupted texture | Tested and Failed → fallback passed | GL 1281, static image shown, `window.__suidReplayError` set |
| 12 | Generic Recorder | context loss / restore | Tested and Failed | `lost=true`, `restored=false` — unresolved |
| 13 | Generic Recorder | loop seam | Partially Supported | `star-burst` delta 12/7/13/16; others 0 |
| 14 | Generic Recorder | resize after extraction | Partially Supported | draws with `gl.getError()=0`, but `uResolution` stale |
| 15 | Same-origin iframe | `mesh-lettering`, `glyph-lottery` | Tested and Passed (Static) | `mode=full-document`, canvas frozen |
| 16 | Cross-origin iframe | generic | Not Tested | Code explicitly refuses (`inspector.js:179-181`) |
| 17 | WebGL inside iframe | `chroma-current` | Tested and Failed (replay) | Mode A bypasses recorder; static freeze only |
| 18 | Nested components | nested canvases | Not Tested | Parallel original/clone index walk exists (`extractor.js:687-691`) but no per-node plan |
| 19 | Multiple canvases | two canvases in one component | Not Tested | Same index walk; no test performed |
| 20 | Mixed rendering | CSS + WebGL / image + canvas overlay | Partially Supported | clip-path overlay case works; general case Unknown |
| 21 | Missing assets | corrupted data URI | Tested and Passed (fallback) | see #11 |
| 22 | Network-dependent components | Tailwind CDN / Unicorn CDN | Partially Supported | CDN tags injected (`extractor.js:213,286`); WebGL replay itself offline |
| 23 | Failed Replay | automatic fallback | Tested and Passed | see #11 |
| 24 | Arm & Reload | popup → registration → reload | Partially Supported | Background path implemented (`background.js:83-102`); validated in harness by init-script injection, **not** by real Chrome extension UI |
| 25 | Interaction Recovery | new pointer input | Not Tested | Only Depth Image recipe observed interactively; no synthetic-event test performed |
| 26 | Visual fidelity | automated equality | Not Tested | No validator exists; manual screenshot comparison used |
| 27 | Memory | JS heap | Tested and Passed (measured) | 7.2–8.0 MB for replay pages |
| 28 | Blind generalization | `silk-waves`, `mosaic-waves` | Tested and Passed | 14 / 37 recorded frames, offline animated |
| 29 | Blind generalization | `chroma-current` | Tested and Failed | see #17 |

## Coverage summary

- Tested and Passed: 12 (including static-only cases correctly labelled)
- Partially Supported: 6 (#4, #13, #14, #20, #22, #24)
- Tested and Failed: 4 (#11 replay failed but fallback passed, #12, #17, #29)
- Not Tested: 7 (#3, #8, #16, #18, #19, #25, #26)
- Not Applicable: 0

## Acceptance gates for the next phase (must be added, not assumed)

1. A validator that independently labels Visual / Motion / Interaction / Offline / Runtime.
2. A result record that names skipped strategies and failure reasons.
3. A real-browser test of the Arm→Reload flow (currently only simulated).
4. WebGL1 and SVG declared Unknown until actually tested.
5. Cross-origin iframe declared `InaccessibleIframe`, not `Success`.
