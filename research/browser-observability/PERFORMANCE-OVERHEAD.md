# Performance Overhead Report

## Navigation timing (3 runs each, `evidence/performance.json`)

| Site | Mode | Runs (ms) | Mean (ms) |
|---|---|---|---:|
| local `/ws` | plain | 334, 333, 335 | 334.0 |
| local `/ws` | CDP enabled | 332, 332, 324 | 329.3 (~-1.4%, noise) |
| reactbits | plain | 1318, 1131, 1086 | 1178.3 |
| reactbits | CDP enabled | 1094, 1065, 1171 | 1110.0 (~-5.8%, noise) |

No measurable slowdown from enabling CDP domains in these trials; variance dominated by
network. The full observe cycle (navigation + interaction + extraction) took ~1.6 s locally,
~3.2 s on reactbits for the current path and ~1.4 s / ~2.7 s for CDP capture.

## Evidence volume (`evidence/*-cdp-events.json`)

| Site | Log size |
|---|---:|
| dom / canvas2d / sw | 2.8 KB each |
| ws | 3.7 KB |
| spa | 5.2 KB |
| iframe | 5.9 KB |
| reactbits | **191.8 KB** (113 events, 54 request/response pairs) |

Current full results were ~6.2 KB each with no network events. The CDP delta is bounded but
can grow with request count; a production collector would need limits/aggregation.

## Reconstruction cost

No offline replay was attempted with CDP evidence in this phase. Prior phases measured
replay artifacts at 26 KB–2.3 MB with 7–10 MB JS heap; adding network/WS evidence would add
storage but not change draw-call replay cost.

## Limitations

No CPU profiling, no memory sampling, no frame-time benchmark. Measurements are wall-clock
only and should be treated as coarse bounds.
