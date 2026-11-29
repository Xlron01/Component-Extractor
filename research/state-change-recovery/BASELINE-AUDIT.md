# WP-SCR-01 — Baseline Audit (code at `634288d`)

Working tree clean. Production files inspected: `content/webgl-recorder.js`,
`content/extractor.js`, `content/pointer-response.js`, `content/intelligence-core.js`,
`content/intelligence.js`, `tests/intelligence.test.js`, and the two research folders.

## What the recorder captures today

`webgl-recorder.js:60-74` wraps every listed WebGL method. Serialisation (`:38-57`):
typed arrays → base64, WebGL objects → numeric id, `HTMLImageElement` → URL string,
canvas/ImageBitmap → data URL, unknown objects → `{__unknown}`.

Captured call families:

| Family | Calls | Captured |
|---|---|---|
| Programs | createShader, shaderSource, compileShader, attachShader, linkProgram, useProgram, getUniformLocation | yes (ids + shader source strings) |
| Uniforms | all uniform setters, including vectors/matrices | yes; dump enriches each setter with `uName` and `program` (`:131-139`) |
| Textures | createTexture, bindTexture, activeTexture, texImage2D, texSubImage2D, texStorage2D, generateMipmap, texParameteri | **calls and object ids** captured; pixel data captured only when supplied as typed array or image/canvas |
| Framebuffers | createFramebuffer, bindFramebuffer, framebufferTexture2D, drawBuffers, readBuffer | calls and ids captured |
| Buffers | createBuffer, bindBuffer, bufferData, bufferSubData | calls, ids and typed-array bytes captured |
| Attributes | createVertexArray, bindVertexArray, vertexAttribPointer, enableVertexAttribArray | captured |
| Draws | drawArrays/Elements/Instanced | captured with timestamp and draw index (`:86-91`) |
| Pointer | pointermove/down/up/enter/leave/cancel | coordinates, rects, DPR, scroll, draw index (`:100-120`) |

## What replay does with it

`extractor.js` `buildGenericReplayScript` splits the log at `startIndex` into setup and
frames (grouped by `clear`), recreates all objects by id, re-uploads stored bytes, and
replays state + draw calls in order. Image assets are fetched at build time and embedded
as data URIs. A static compositor frame is always embedded as fallback. This is a
**deterministic stateful replay** of recorded calls.

`PointerResponseRecovery` is an optional override layer on top of that replay: it changes
only numeric uniform values keyed by program+location, using a calibrated response
surface (`content/pointer-response.js`). It does not touch textures, framebuffers, buffers,
programs or materials.

`intelligence-core.js` planner priority is unchanged: SpecializedLiveRecipe →
PointerResponseRecovery → GenericWebGLRecorder → static paths.
`intelligence.js` orchestrator records `processorTrace` (invoked/applied), static +
runtime validation, capability statuses, and compact `extractionEvidence` in storage.

## Boundaries — explicit

### Already captured
- Object creation/destruction calls and numeric identities.
- Shader source strings and program assembly order.
- Uniform setter values with program/name/draw context.
- Typed-array uploads (bufferData, bufferSubData, texImage2D, texSubImage2D).
- Image/canvas texture sources (as URL or data URL).
- Framebuffer binding and attachment calls.
- Draw call order and timestamps.
- Pointer events with spatial context.

### Partially captured
- **Texture content updates**: calls and data bytes are logged, but the recorder does not
  know *which texture is simulation state* vs a static photo, nor what the bytes mean
  (velocity field, accumulation buffer, particle positions). `copyTexImage2D` /
  `copyTexSubImage2D` are **not in the METHODS list** — GPU-to-GPU copies are invisible.
- **Texture switching**: bindings and active units are logged, but replay maps ids
  mechanically; semantic switching (material variant, state texture ping-pong) is not
  interpreted.
- **Framebuffer ping-pong**: bind/attach calls are logged, but the meaning of
  "read previous state, write next state" is not represented.
- **Buffer updates**: bytes are logged, not the semantic layout of dynamic vertex data.
- **Program/material changes**: program switches and uniform replacements are logged as
  calls; recompilation conditions and render-configuration decisions are not.

### Not captured
- JS-side state that decides *what* to upload (simulation step logic, input handler state).
- `copyTex*` GPU copies, `blitFramebuffer`, compute-style passes outside listed methods.
- Shader compile-time variation driven by JS conditions beyond logged sources.
- Any mapping from new user input to new texture contents / particle positions.
- Cross-component state leakage is prevented only by clearing `window.__suidPointerModel`
  after extraction; there is no general state isolation layer.

## Consequence

A recorded log can reproduce the *observed* animation frame-for-frame, including FBO
ping-pong and texture updates, because replay repeats the same calls. That is **stateful
replay**, not interactive recovery. Nothing in the current baseline can turn a new input
into new texture content or new simulation state. Previous `light-follow` research
identified `uVelocity` as a sampler fed by such texture updates — the exact boundary this
phase investigates.

No recorded WebGL call should be treated as sufficient evidence of recovered semantics.
