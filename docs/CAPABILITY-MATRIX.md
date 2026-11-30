# Capability Matrix — 1.1.0

| Capability | Status | Notes |
|---|---|---|
| DOM/CSS extraction, nested elements, CSS variables, scoped styles | Verified | core pipeline |
| CSS animation shorthand/longhand, multiple animations, referenced keyframes | Verified | keyframes copied only when referenced |
| Missing keyframes | Reported | explicit limitation, no fabricated animation |
| Open / nested Shadow DOM, slots, scoped styles | Verified | declarative serialization |
| Closed Shadow Root | Unsupported | never represented as recovered |
| Static Canvas fallback | Verified | compositor frame |
| Generic WebGL replay (top-level) | Verified | recorded replay, not input-responsive |
| Specialized Depth Image recipe | Verified | legacy compatibility gate |
| Pointer Response Recovery | Verified on supported cases | requires real calibration |
| iframe extraction / static fallback | Verified | same-origin accessible frames |
| WebGL inside iframe | Unsupported | including `chroma-current` |
| comparison-slider / ordinary DOM pages | Verified | regression suite |
| Multi-extraction queue | Verified in 1.1.0 | serialized concurrency 1 |
| Single Workspace reuse | Verified in 1.1.0 | race-safe singleton |
| Local persistence / migration | Verified in 1.1.0 | 1.0.0 data preserved |
| Component Library / Export | Verified in 1.1.0 | standalone HTML output |
| Preview | Verified in 1.1.0 | sandboxed iframe, no extension APIs |
| Optional Browser Observability | Verified | opt-in, fail-open, no network sends |
