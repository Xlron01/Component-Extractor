# Coverage Comparison

| Observable | Current path | CDP path | Delta |
|---|---|---|---|
| DOM structure / computed styles | yes | partial (mutation events + evaluate) | current stronger |
| CSS variables / pseudo elements | yes | no dedicated access | current stronger |
| Images / clip-path assets | yes | network URLs only | current stronger for reconstruction |
| WebGL calls / uniforms / FBOs | yes (with arm) | none | current only |
| Pointer events | yes | indirect (input timing) | current stronger |
| Network requests | no | 54 on reactbits, 2 on SPA, 1 on WS/SW | **CDP only** |
| WebSocket frames | no | created/sent/received with payloads | **CDP only** |
| Service Worker targets | no | 1 registered target | **CDP only** |
| Console / exceptions | no | CDP Runtime/Log events | **CDP only** |
| Frame navigation timeline | no | 2 frame events on iframe page | **CDP only** |
| External script source | no (inline only via DOM) | 46 parsed scripts, source retrievable | **CDP only** |

## Practical gain

The candidate path adds evidence classes that are currently invisible: network-driven data,
real-time message payloads, background worker presence, frame navigation and console errors.
These can support offline **evidence** (e.g., record a WS response and embed it) but do not
automatically reconstruct interactive behaviour.

## Practical non-gain

For the tested interactions, CDP added no information that changed the selected extraction
strategy or converted a static result into an interactive one. The WebGL components still
required the project's own recorder; `light-follow` remained a negative case in earlier
phases.

## Held-out note

`/spa`, `/ws`, `/iframe`, `/sw` and reactbits were not used to design the CDP collector.
Novel evidence appeared in all of them, so the coverage delta is not a single-site artifact.
