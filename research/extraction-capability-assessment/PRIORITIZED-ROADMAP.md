# Prioritized Roadmap — Top 3 Production Gaps

Scoring: Impact/Cost/Confidence/Reuse/Risk each High/Medium/Low.

| Rank | Gap | Impact | Cost | Confidence | Reuse | Risk | Why |
|---|---|---|---|---|---|---|---|
| 1 | CSS animations + Shadow DOM extraction | High | Low–Medium | Medium–High | High | Low | Large number of DOM/CSS effects; existing flattening engine can be extended; gap proven by isolated probe |
| 2 | WebGL replay inside iframe | High | Medium | Medium | High | Medium | Many docs previews use iframes; generic replay/processor already exists; only context bridge missing |
| 3 | State-driven / texture-feedback recovery | High | High | Low | Low | Medium | High value but no observable channel found; needs a different recorder class |

## Recommendation

Work in this order **only after separate authorization**:

1. **CSS/Shadow DOM** — extend existing DOM processor: harvest `@keyframes`, animation
   shorthand values, and traverse `shadowRoot`. Acceptance: gap probe output contains
   keyframes and shadow content; existing 13-case regression unchanged.
2. **Iframe/WebGL bridge** — allow recorder dump from the iframe document and pass the
   existing generic replay model into that frame. Acceptance: `chroma-current` switches from
   Static to Animated Replay with frame counter; no cross-origin access; recipe priority intact.
3. **State-driven recovery** — do **not** start yet. Requires a falsifiable new hypothesis and
   likely State-change Recording; previous experiments rejected the current instrumentation path.

## Engine policy

All three options must reuse existing engines where possible. No new engine is recommended
until option 1 and 2 attempts show existing processors cannot cover the behaviour.
