# WP-SCR-06 — Feasibility Prototype

Source: `state-change/recorder.js` (production research recorder), `build_replay.js`,
`stateful_test.js`. Artifact: `evidence/replay-lightfollow.html`, screenshots in
`evidence/runs/replay-*.png`.

## What was built

A standalone replay of the recorded `light-follow` command stream: 18,351 setup calls +
77 recorded frames (14,212 frame entries), 2.35 MB HTML, image/texture data embedded,
no external requests. Object identities, FBO ping-pong and draw order are preserved.

## What it proves

- The full stateful command stream can be replayed offline with **0 JS errors** and
  **0 network requests**.
- Frame counter advances (48 frames observed), so the replay loop runs.
- New pointer input in the artifact produced **no change** in the rendered frame at matched
  frame indices (hashes identical for `still` and `new-input` at frames 20 and 40).

## What it does not prove

- The replay screenshot is a static dot pattern; frame-to-frame screenshots were identical.
  The multi-pass simulation did not visibly advance in the standalone artifact, so this is
  **not** a faithful reproduction of the live animation either.
- New input did not change output → no interactive recovery.

## Classification

**Stateful Replay (partial/failed visual reproduction), NOT interactive recovery.**

Per the phase rules, this is not presented as success. The missing capability is the
mapping from pointer input to GPU state; the recorded WebGL call stream does not contain it
(see `TARGET-EVIDENCE.md` and `CONTROLLED-EXPERIMENTS.md`).

## Reproduction

```
cd site-inspect/state-change
node ../recorder.js https://pro.reactbits.dev/docs/components/light-follow rec-lightfollow.json
node ../build_replay.js rec-lightfollow.json replay-lightfollow.html
node stateful_test.js
```
