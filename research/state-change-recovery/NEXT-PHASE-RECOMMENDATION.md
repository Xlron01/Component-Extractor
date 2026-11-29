# WP-SCR-09 — Next-phase Recommendation (not started)

## Recommended smallest independently useful phase

**Input-to-State Capture Extension** — a research-only recording upgrade, not a recovery
strategy. Goal: determine whether the missing mechanism in `light-follow` is observable at
all when every plausible GPU state channel is recorded.

Scope:

1. Add `copyTexImage2D`, `copyTexSubImage2D`, `blitFramebuffer`, `readPixels`,
   `texSubImage3D`, `clearBuffer*` and all `uniform*fv` variants to the research recorder.
2. Record full texture contents for every framebuffer-attached texture at frame boundaries
   (or a hash + sampled pixels first, to bound cost).
3. Record JS-side input handlers that lead to WebGL calls: bridge `pointermove` → next
   `texSubImage2D`/`bufferSubData`/`uniform*fv` with a bounded correlation window.
4. Re-run controlled A-J experiments on `light-follow`.
5. Only if a repeatable input→state signal appears, design a transition model; otherwise
   classify the effect permanently as unsupported by call-level inference.

## Why this and not a replay engine

The replay engine already exists; adding another replay variant cannot create information
that was never recorded. The boundary is recording coverage, not replay fidelity.

## Explicitly out of scope for the next phase

- Production integration, strategy priority changes, PointerResponseRecovery changes.
- WebGL1, cross-origin iframe, generalized shader decompilation.
- State-change recovery claims without held-out input evidence.
- Texture simulation reconstruction without a demonstrated input→state channel.

## Acceptance gate for that phase

A new input must produce a different captured state payload at the same elapsed time and
the same previous state, repeated in ≥3 runs, before a transition model is attempted.

## Reproduction instructions for this phase

See `PROTOTYPE-REPORT.md` for the light-follow replay commands. Raw experiment data and
phase analyses are in `evidence/runs/`. Paired visual controls are in
`evidence/lightfollow-fixed.png`, `-move.png`, `-move-control.png` and the MAD results in
`TARGET-EVIDENCE.md`.
