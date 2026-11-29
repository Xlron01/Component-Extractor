# Architecture Comparison — Observability Paths

Evidence: `evidence/observability-results.json`, `evidence/*-cdp-events.json`,
`evidence/source-probe*.json`, `evidence/current-full-*.json`.

## Paths compared

| Path | What it actually observes | Where it runs | Overlap with current |
|---|---|---|---|
| **Current project hooks** (`webgl-recorder.js`, `extractor.js`, `intelligence*.js`) | DOM snapshot, computed styles, CSS vars, images/clip-path, pointer events, WebGL calls with object ids/uniform names, iframe routing | content script in tab (isolated world) + MAIN-world recorder | baseline |
| **CDP via Playwright** | Network requests/responses with initiator, WebSocket created/sent/received frames, console/exceptions, Log entries, Page frame navigations, DOM insert/attribute events, frame tree, Debugger parsed scripts + source | debugging session controlled by Playwright | complementary: no WebGL calls, no computed-style flattening |
| **Playwright Browser/Context/Page API** | `page.on('request'/'response')`, `context.on('serviceworker')`, `page.frames()`, `page.on('console'/'pageerror')` | same debugging session | mostly a wrapper over CDP; no extra semantics |
| **Network capture** | 54 requests on reactbits, `/api/route?r=detail` on SPA, WS upgrade URL | CDP `Network.enable` | **not available** in current path |
| **WebSocket frames** | `ws-created`, `ws-sent` payload `ping-…`, `ws-received` payload `echo:ping-…` | CDP Network domain | **not available** in current path |
| **Service Worker observation** | one SW target URL after registration | `context.serviceWorkers()` | **not available** in current path |
| **Runtime / JS execution context** | console calls, exceptions, parsed script ids/URLs, `Debugger.getScriptSource` | CDP Runtime/Debugger | current sees inline script text in DOM clone but not external chunk source |
| **Frame/iframe tree** | two frame navigations on iframe page, `Page.getFrameTree` | CDP Page domain | current sees iframe DOM and route but not frame navigation timeline |
| **DOM mutation / computed style** | DOM child/attribute events; computed styles via `page.evaluate` | CDP DOM + Runtime | overlaps current flattening; mutation timeline is extra |
| **Canvas/WebGL resource/state** | full command log from project hooks | MAIN-world hook | CDP provides no equivalent; current is stronger here |

## Key conclusion

CDP and the current hooks are **complementary**, not competing. CDP adds network, WebSocket,
service-worker, console and script-source evidence; current hooks add WebGL command-level
state and computed-style/DOM reconstruction. Neither path alone exposes source-level
semantics or guarantees interactive recovery.

## Integration caveat (not tested here)

A shipped MV3 extension cannot attach CDP to arbitrary tabs the way Playwright does; it
would require the `debugger` permission and explicit user consent. This research ran only in
a controlled Playwright session. No production integration was performed.
