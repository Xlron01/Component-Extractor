# WP-SCE-02 — Targeted Hook Extension

Isolated prototype: `site-inspect/capture-extension/instrument.js`.
Verification: `site-inspect/capture-extension/hook_probe.js`.
No production file was touched.

## Hooks added (each tied to a research question)

| Hook | Question | Recorded fields |
|---|---|---|
| `copyTexImage2D`, `copyTexSubImage2D`, `blitFramebuffer`, `readPixels`, `texSubImage3D`, `copyTexSubImage3D`, `framebufferTextureLayer` | does pointer input travel through GPU-side copies? | object ids, coords, framebuffer/program/context ids, frame, seq, GL error |
| all `uniform*fv` and `uniformMatrix*fv` variants | are pointer coordinates uploaded as vector arrays? | name/program via getUniformLocation join, typed-array length + FNV hash + first 8 bytes (bounded) |
| `texImage2D`, `texSubImage2D` | are texture contents updated after init? | same bounded typed data metadata; image source URL only |
| `bindTexture`, `activeTexture` | does pointer change texture-unit/sampler binding? | object ids, unit, program, frame |
| `bindFramebuffer`, `framebufferTexture2D` | does pointer alter render targets? | object ids, attachment, frame |
| `bufferData`, `bufferSubData`, `vertexAttribPointer` | does pointer rewrite dynamic geometry? | typed data metadata, buffer id, attribute layout |
| `useProgram`, `createProgram`, `getUniformLocation` | identity of the affected program/uniform | program id, location id, name |
| `draw*` | which draw sequence follows an input | draw index via log sequence, program, frame |
| six pointer events | input timeline | client/page coords, canvas rects, DPR, viewport, scroll, input sequence number, frame |

## Per-call metadata

Every log entry has: `m` (method), `a` (serialized args), `r` (created object id),
`ctx` (WebGL context id), `program`, `frame` (increment on `clear`), `seq` (global call
sequence), `input` (input event sequence number at call time), `t` (ms), `err` (thrown
exception), `glErr` (only for targeted copy/blit/read hooks).

Typed payloads are deliberately **not** stored in full: length + FNV hash + first 8 bytes
are enough to detect content changes and bound memory. A 220k-entry cap prevents runaway
logs (`S.dropped` records overflow).

## Probe result (`hook_probe.js`)

Calling `copyTexSubImage2D`, `blitFramebuffer`, `uniform2fv` on a test WebGL2 context
produced log entries with `ctx=3`, `frame=0`, `program=5` (uniform), `glErr=1282` for the
two copy/blit calls (incomplete test FBO — expected), and a Float32Array hash for the
uniform array. This confirms both interception and serialization.
