# WP-SCE-01 — Instrumentation Coverage Audit

Verified against `content/webgl-recorder.js` at HEAD `720d179`, plus an empirical probe
(`site-inspect/capture-extension/coverage_probe.js`) that called each suspect API on a real
WebGL2 context and dumped the recording node.

## Actual hook list (`webgl-recorder.js:60-75`)

Programs/shaders: createShader, shaderSource, compileShader, attachShader, linkProgram,
createProgram, useProgram, deleteShader/Program, bindAttribLocation, getUniformLocation,
getAttribLocation.

Textures: createTexture, bindTexture, activeTexture, texImage2D, texSubImage2D,
texStorage2D, generateMipmap, texParameteri/f, pixelStorei, createSampler, bindSampler,
samplerParameteri.

Framebuffers: createFramebuffer, bindFramebuffer, framebufferTexture2D,
framebufferRenderbuffer, createRenderbuffer, bindRenderbuffer, drawBuffers, readBuffer.

Buffers/attributes: createBuffer, bindBuffer, bufferData, bufferSubData, createVertexArray,
bindVertexArray, vertexAttribPointer, vertexAttribDivisor, enable/disableVertexAttribArray.

Uniforms: scalar `uniform1f/2f/3f/4f`, `uniform1i/2i/3i/4i`, vector arrays
`uniform1fv/2fv/3fv/4fv`, integer arrays `uniform1iv/2iv/3iv/4iv`, matrices
`uniformMatrix2fv/3fv/4fv`, uniformBlockBinding, bindBufferBase/Range.

State/draws: enable/disable, blend/depth/cull/stencil/clear/viewport/scissor, all listed
draw variants, flush/finish.

Pointer: six pointer event types (`:96-120`) with coordinates, rects, DPR, viewport,
scroll, draw index.

## Empirical results

Probe called `copyTexImage2D`, `copyTexSubImage2D`, `blitFramebuffer`, `texImage2D`,
`texSubImage2D`, `uniform2fv`. Logged methods were only:

```
createTexture, bindTexture, texImage2D, texSubImage2D, createFramebuffer,
bindFramebuffer, framebufferTexture2D, createProgram, useProgram,
getUniformLocation, uniform2fv
```

`uniform2fv` was fully recorded as base64 typed data (`AAAAPgAAYD8=` = [0.125,0.875]).

## Coverage classification

| Category | APIs | Notes |
|---|---|---|
| **Hooked and recorded** | most of the list above, including all `uniform*fv`, `bufferData/SubData`, `texImage/SubImage`, FBO bind/attach, texture bind/unit, program/uniform location, draws, pointer events | typed arrays serialized completely as base64 |
| **Hooked but incompletely recorded** | `texImage2D`/`texSubImage2D` with `HTMLImageElement` source → URL string only (pixels not hashed at call time); canvas/ImageBitmap → data URL; `getUniformLocation` → name is added only at dump-time join, not on the setter entry; `draw*` → no program id attached at call time; all entries → no context id and no frame id (only draw count + timestamp) |
| **Not hooked** | `copyTexImage2D`, `copyTexSubImage2D`, `blitFramebuffer`, `readPixels`, `clearBuffer*`, `texSubImage3D`, `copyTexSubImage3D`, `compressedTex*`, `framebufferTextureLayer`, `multiDraw*`, `drawRangeElements` | GPU-to-GPU copies and several state channels invisible |
| **Not applicable** | WebGL1-only extensions, compute shaders, WebGPU | context is WebGL2 |

## Consequence for the missing channel

If the pointer→GPU link is implemented through GPU copies (`copyTex*`/blit) or a 2D canvas
outside these hooks, it is invisible to the production recorder. If it is through typed
uniform arrays, it would be visible — the previous study found no pointer-correlated
uniform of any kind, so that channel is empirically weak for `light-follow`.
