# Security and Access Limitations

## What was authorized and used

- Local HTTP/WS server on `127.0.0.1:8787`, created solely for this study.
- Public `pro.reactbits.dev` pages previously used and openly accessible.
- A Playwright-controlled Chrome for Testing session with CDP attached to that session only.
- No authentication, bypass, evasion, or access to private/protected data.

## Access boundaries

| Boundary | Status |
|---|---|
| Cross-origin iframe internals | Not accessed; same-origin local iframe only |
| Authenticated sessions | Not tested |
| `Network.getResponseBody` payloads | Not captured; only request/response metadata |
| WebSocket frames outside debugged session | Not accessible |
| Service Worker source code | Not retrieved; only target URL |
| WebGL internals beyond hooks | Not accessible via CDP |
| Browser/OS layer below CDP | Not accessible |

## Production feasibility caveat

A shipped MV3 extension cannot attach Chrome DevTools Protocol to arbitrary tabs the way
Playwright does. Doing so would require the `debugger` permission and explicit user consent
(or a separate debugging workflow). This research therefore does **not** establish that CDP
can become an in-extension runtime layer. It establishes what CDP evidence exists in a
controlled session.

## Data handling

Captured evidence contains local test payloads (`ping-*`) and public URLs. No credentials,
cookies or personal data were captured. Evidence is stored in the research repo only; no
external telemetry was added.

## Over-claim guard

Extra observability does not imply permission to reconstruct or replay third-party
application logic. Network/WS evidence may contain copyrighted or dynamic data; any future
use would need separate policy/legal review.
