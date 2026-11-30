# Known Limitations — 1.1.0

- **WebGL inside iframes is unsupported**, including `chroma-current`. The bounded attempt was rejected and documented in `research/wp-webgl-iframe/ATTEMPT-REPORT.md`. Current status is IframeRecovery / StaticFrame with an explicit limitation.
- Closed Shadow Roots are unsupported and never represented as recovered.
- Cross-origin inaccessible documents cannot be inspected beyond what the browser exposes.
- Some outputs contain optional external CDN references (Tailwind / Unicorn). Verified behavior of tested artifacts does not require them, but they remain listed as external dependencies.
- Generic WebGL replay reconstructs recorded draw calls; it is not a full engine and does not claim interaction recovery without new pointer evidence.
- Job execution is serialized (concurrency 1). Large queues are managed, not run in parallel.
- If the source tab is closed or navigated before its queued job runs, the job fails with a clear reason; it is not silently recovered.
- Observability redacts query values and token-like path segments, but any sensitive text deliberately embedded in page content remains part of the extracted artifact.
- Store publication requires an active Chrome Web Store developer account; see release report for actual submission status.
