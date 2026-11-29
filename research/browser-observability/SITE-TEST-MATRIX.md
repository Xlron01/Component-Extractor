# Site Test Matrix

Sites: 6 local pages on `http://127.0.0.1:8787` (explicitly created for this authorized
study) and one public page used in earlier phases. Each site was tested first with the
current extraction path, then with the CDP candidate path. Interaction was fixed and
repeatable per site. Raw evidence: `evidence/observability-results.json` and per-site event
logs.

| Site | Category | Interaction | Current path result | CDP evidence | Held-out? |
|---|---|---|---|---|---|
| `/dom` | traditional DOM/CSS | click `#b` | `DomCssExtraction` | 1 request, 1 response, 1 frame | development |
| `/spa` | JS SPA | click detail route | `DomCssExtraction` | request `/api/route?r=detail` — **new, interaction-linked** | held-out |
| `/canvas2d` | Canvas 2D | pointer move | `StaticCanvasRecovery` | 1 request/response, frame | development |
| `reactbits/star-burst` | WebGL + network | pointer move | `DomCssExtraction` (no arm → no WebGL detection) | 54 requests/responses, 4 DOM attribute events, 192 KB event log | held-out |
| `/ws` | WebSocket | click send | `DomCssExtraction` | `ws-created` + `ws-sent` (`ping-…`) + `ws-received` (`echo:ping-…`) — **new** | held-out |
| `/iframe` | iframe | click inner button | `DomCssExtraction` | 2 requests, 2 frame navigations — **new frame timeline** | held-out |
| `/sw` | Service Worker | register + postMessage | `DomCssExtraction` | 1 service-worker target URL — **new** | held-out |

## Proof that new evidence was unavailable in current path

Full current results for `/ws`, `/sw`, `/spa` (`evidence/current-full-*.json`) contain no
`network`, `webSocket` or `serviceWorker` fields. The CDP logs contain all three. This is a
measured coverage delta, not a claim based on tool names.

## Correctness / source linkage

- SPA request URL matches the clicked route (`detail`).
- WebSocket sent payload `ping-<timestamp>` matches the button handler and is followed by
  an `echo:ping-<timestamp>` frame ~2 ms later.
- Service Worker target appears after the register click.
- Iframe frame events correspond to host and child documents.

## Negative results

- No CDP evidence revealed a new WebGL state channel.
- No CDP evidence changed the extraction strategy of the current path (all remained
  DOM/CSS or static canvas), so additional observability did **not** by itself improve
  recovery for these cases.
