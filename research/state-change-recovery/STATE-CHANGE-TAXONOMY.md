# WP-SCR-02 — State-change Taxonomy

Six mechanisms are treated separately. "Capture" means the production recorder logs the
call; "Semantics" means the system knows what the state represents.

## 1. Texture content updates

| API | Identity | Data needed | Frame order | Deterministic? | Storage | Replay requirement | New input? | Failure modes |
|---|---|---|---|---|---|---|---|---|
| `texSubImage2D` | texture id + target/level/offset | bytes or source image + size | must follow texture creation and binding | bytes are deterministic; *why* they changed is not | proportional to pixels per frame | replay upload in same position | only if input→bytes model exists | missing update, wrong texture unit, stale content |
| `texImage2D` after creation | texture id | full pixel data + format/type | redefines allocation | same as above | high | replay reallocation | same | format mismatch, lost mipmaps |
| `copyTexImage2D` | source FBO + texture id | source framebuffer content | depends on previous pass | yes if source state replayed | low (no pixels) | replay source framebuffer first | no direct input path | **not currently captured** |
| `copyTexSubImage2D` | source FBO + texture id + rect | source pixels | depends on previous pass | same | low | same | no | **not currently captured** |

## 2. Texture switching

Switching the bound texture object, active texture unit, or replacing contents between
draw calls. Captured as `activeTexture`/`bindTexture` ids. Semantic meaning (state texture
vs source photo vs lookup) is unknown. Replay needs id mapping and correct binding order;
failure modes: unit mismatch, wrong id map, state leakage between components. New input can
only influence switching if a model maps input → chosen texture id, which the baseline does
not provide.

## 3. Framebuffer / render targets

Binding different FBOs, intermediate textures, ping-pong, reading previous state and
writing next. `bindFramebuffer`/`framebufferTexture2D` are captured. Determinism depends on
replaying *all* passes in order. Storage cost is low (calls + ids); the texture bytes they
write are captured only when they originate from JS uploads. New input requires
reconstructing the update pass, not just replaying it. Failure modes: framebuffer mismatch,
missing attachment, incomplete FBO, context loss.

## 4. Buffer and geometry updates

`bufferData`/`bufferSubData` bytes and `vertexAttribPointer` layouts are captured. Dynamic
vertex data (particle positions) is deterministic if the bytes are replayed. Storage cost
can be large per frame. New input needs a model that computes new vertex bytes. Failure
modes: wrong buffer id, stale attribute state, stride/offset mismatch.

## 5. Program and material changes

`useProgram`, `shaderSource`, `uniform*` and `getUniformLocation` are captured. Uniform-set
replacement and program switching are reproducible call-by-call; recompilation driven by JS
conditions is not semantically represented. Render configuration (`enable`/`disable`,
blend/depth/cull) is captured. New input can affect numeric uniforms (already supported) but
not which program or shader variant is chosen. Failure modes: wrong program context, shader
compile failure in replay, uniform location mismatch.

## 6. Simulation state

Velocity fields, particle positions, feedback loops, accumulation buffers,
history-dependent visual state. This is a *semantic* layer built on mechanisms 1-4. A
recorded log reproduces one trajectory; it does not expose the transition function.
Determinism: the trajectory is deterministic, the transition rule is unknown. Storage:
potentially large (all per-frame uploads). Replay requirement: exact ordering. New input
requires state-transition reconstruction. Failure modes: path dependence, accumulated
state divergence, non-deterministic JS decisions, context loss.

## Recovery classification principle

| What we can do | Honest label |
|---|---|
| Replay recorded texture/FBO/buffer mutations | **Recorded Stateful Replay** |
| Replay recorded mutations + change a numeric uniform from new input | **Partial State Recovery** (already in PointerResponseRecovery) |
| Compute new texture/buffer content from a new input and replay the rest | **Input-responsive State Recovery** |
| Nothing above works | **Failed / Unknown** |

Never call the first row interactive recovery.
