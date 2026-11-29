# WP-PB-03 — Controlled Experiment Protocol

Isolated scripts: `site-inspect/pointer/instrument.js`, `experiment.js`, `analyze.js`.
Raw evidence: `evidence/*-run*.json`, `evidence/environment.json`,
`evidence/*-run*-analysis.json`.

## Design

Four effects were tested, three independent runs each:

- `depth-image` — known interactive reference (used to validate the instrument, not as
  proof of generic inference).
- `glass-reveal` — candidate discovered by screening.
- `liquid-swap` — candidate that screening suggested might be pointer-driven.
- `star-burst` — **negative control**, screening showed only `uTime`.

Additional screened cases: `mosaic` (time-only), `staggered-text` (no canvas),
`light-follow` (pointer appears to feed a texture simulation, not a simple uniform),
`cursor-wave` (no uniform calls captured), `dot-shift`/`halftone-wave` (time-only).

## Phases (per run, same page and viewport)

| Phase | Intervention | Purpose |
|---|---|---|
| A0 | pointer stationary at centre, 1000 ms | measure natural time drift/noise |
| B1/B2/Bheld | X = 0.15 / 0.85 / **0.35**, Y fixed at 0.5 | horizontal intervention; **0.35 held out** |
| C1/C2/Cheld | Y = 0.2 / 0.8 / **0.35**, X fixed | vertical intervention; 0.35 held out |
| D1/D2 | diagonal (0.15,0.2) → (0.85,0.8) | combined movement |
| E1/E2/Eagain | return to previous positions at later times | repeatability / history |
| F1-F4 | randomized order of the same positions (seeded per run) | break time/order confounding |

Wait after each move: 850 ms; settled value = mean of last 3 samples in the phase.
Normalized coordinates are computed from the canvas bounding rect captured at event time.

## Environment control

Viewport 1440×900, DPR 1, scroll 0, same canvas rect in all three runs of an effect
(recorded in `evidence/environment.json`). No site clock or RAF was modified. No real
user data was recorded; only synthetic pointer moves from the harness.

## Causal criteria (not correlation alone)

For each uniform component:

1. `bRange / cRange` must exceed 3× stationary noise.
2. Two competing predictors are fitted between B1 and B2:
   - **time model** interpolates by timestamp,
   - **position model** interpolates by normalized X (or Y).
3. A uniform is labelled pointer-driven only if the position model beats the time model
   (`errPos < 0.6 × errTime`) *and* the held-out error is within 20% of the intervention
   range; a tighter 10% threshold adds `PartiallyExplained`.
4. E/F repeats test whether the same position yields the same value at different times
   and orders; large deviation with a good position model becomes `SmoothedResponse`.

This design separates the four requested possibilities: time-only (time model wins),
pointer-only (position model wins), time+pointer (both signals present), and
ambiguous/other (neither model explains).
