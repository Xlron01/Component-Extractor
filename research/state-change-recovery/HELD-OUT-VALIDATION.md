# WP-SCR-07 — Held-out Validation

Evidence: `evidence/runs/replay-*.png`, `evidence/runs/allmethods-*.json`,
`evidence/lightfollow-*.png`, `evidence/runs/light-follow-*-analysis.json`.

## Held-out conditions applied

- New pointer positions not used during recording: (0.85, 0.25) in the replay artifact.
- New movement sequences: F (randomized), G (return after accumulated state), J (different
  path, similar elapsed time).
- Repeated positions after accumulated state: E and G.
- Time progression without pointer: A and paired `still` replay run.
- Reset/restart: H (fresh page) and `move-control` paired run.
- Negative controls: star-burst (time-only), staggered-text (no canvas), liquid-swap
  (no confirmed dynamic state), `new-input` on the replay artifact.

## Outcomes

| Case | Outcome | Evidence |
|---|---|---|
| light-follow live page, different pointer paths | visual difference (MAD 0.243) | paired screenshots |
| light-follow live page, identical pointer path | identical (MAD 0) | move vs move-control |
| light-follow replay, new input | no frame change at matched frame indices | hashes equal at f20/f40 |
| light-follow replay, time only | no visible motion | identical screenshots across frame 20/40 |
| star-burst | time-only, no pointer response | uTime monotonic, no override |
| liquid-swap | no confirmed texture/state response | 0 post-init uploads |
| staggered-text | no canvas | static control |

## Status mapping

- Static Recovery: staggered-text control.
- Recorded Stateful Replay: attempted for light-follow; frames advance but visual state did
  not reproduce → not accepted as recovery.
- Input-responsive State Recovery: **not achieved** for any target.
- Partial State Recovery: not applicable — no state transition was reconstructed.
- Failed Recovery: light-follow replay with new input.
- Unknown / Not Tested: cross-origin iframe, WebGL1, other state-heavy effects.

No status in this table is called `Verified`. A Verified result would require a new input to
change the recovered output, which was not observed.
