# RECOVERY-PLAN — recoverable capabilities, gaps, and the minimal fix set

## A. Capabilities that can be restored/are restored (evidence-backed)

| Capability | Historical state | Current state | Action |
|---|---|---|---|
| Same-origin iframe selection → iframe **content** | worked (legacy flow) | **restored in the queued flow this session** (Phase-4: `Completed` + marker + `full-document`) | none — done (working tree) |
| srcdoc iframe selection → content | worked (legacy) | **restored** (CRR T9: `div-ibox` artifact, job `Completed`) | none — done |
| Click-through of transparent overlays (shield drilling) | worked | works (unchanged code) | none |
| Clip-path overlay promotion (comparison slider) | worked | works (byte-identical code) | none |
| Canvas click keeps the canvas as root | **broken since `d36b2f8`** (canvas classified as a shield) | **fixed this session** (CRR T4: `canvas-c2d` artifact) | none — done |
| Spline / Unicorn hidden-background recovery | worked | works (code present) | none |
| Runtime validation & honest capability statuses | none at the audit baseline | present (intelligence layer) | none |
| WebGL armed replay + pointer recovery (Firefox) | Chrome-era only | works on Firefox (session fixes `ce1c092`+TDZ) | none — done |

## B. Capabilities that need NEW development (no historical mechanism to restore)

| Gap | Evidence | Smallest useful development |
|---|---|---|
| **SPA-safe target identity** — the `data-suid-target-id` marker is lost when a client-side re-render replaces the node (`Target element no longer present…`, reproduced on `pro.reactbits.dev/docs/components/horizon-bloom`) | `scripts/horizon-debug.mjs` output; identical registry code at `6be159a` (not a regression — an original limit) | re-resolve the target by a captured **selector path + geometry** at execution time, and fail with a re-select prompt instead of a dead job |
| **Ancestor/descendant selection UI** — covered components (e.g. every canvas on `pro.reactbits.dev`) can only yield the topmost layer on a real click | CRR Pro exploration: all 3 landing canvases `clickable: false` | a hover "drill in/out" control (Esc / arrow keys) that re-runs `getTargetElement` with a forced element — small, uses the existing inspector |
| **Re-attaching the lost E2E harness** — `site-inspect/` is gone; regression protection for the historical 11 cases is currently carried by the CRR matrix + unit tests | `EVIDENCE-MAP.md` "NOT FOUND" | re-create a minimal harness (the CRR matrix already exercises every historical class except the Depth-Image specialized recipe, whose fixture is lost) |
| **Chrome re-verification** of this session's fixes | no Chrome binary on this device | run the CRR matrix + Phase-4 probe once on a Chrome machine before any release |

## C. Executive recommendation — the smallest fix set that restores proven-working functionality

The functionality **proven to have worked historically and broken in the primary flow** is exactly one thing: **iframe selection (same-origin and srcdoc) through the queued flow**, plus the directly-evidenced canvas-root defect. Both are already fixed in the working tree; the recommendation is about *landing* them safely:

1. **Keep and commit the four working-tree changes** (`content/inspector.js` identity split + `resolveExtractionRoot` + `CONTENT_ELEMENTS`; `background/job-manager.js` `frameUrl` + frame-routed dispatch). They are minimal, additive, and behavior-neutral on Chrome by construction.
2. **Keep the six regression tests** (`tests/crr-regressions.test.js`) as the gate: canvas-root, frame-identity, fail-closed on real navigation, exactly-once dispatch, replay invariants. 75/75 unit tests pass.
3. **Re-run the two documented verifications before any release**: the Phase-4 probe (queue + legacy, iframe) and the CRR matrix (13 cases incl. `pro.reactbits.dev`). Both are scripted and repeatable.
4. **Do NOT** re-open the architecture, the CSP, permissions, or the preview; **do NOT** release or merge until Chrome re-verification exists.
5. **Defer** section B's items (SPA identity, drill UI, harness) to their own approvals — they are new development, not restoration.

**Bottom line:** the historical workflow is now understood end-to-end from evidence; one proven capability (iframe selection in the primary flow) and one proven defect (canvas root) are fixed and verified side-by-side against the historical build; nothing else that demonstrably worked has been lost.