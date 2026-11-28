# WebGL Recorder — Integration & Hardening (WP-1 … WP-4)

## WP-1: hardening results

| Check | Result |
|---|---|
| Multiple replay cycles | Frames advance steadily (3→29→54 in 700 ms samples); screenshots differ across all three samples. |
| RAF / frame timing | 14–55 recorded frames looped; no drift or stall in 4 effects. |
| Loop seam | `liquid-swap`, `glass-reveal`, `grain-wave` seamless at sampled pixel; `star-burst` shows a visible jump (delta 12/7/13/16 RGBA) at the loop point. |
| Canvas resized after extraction | Draws still succeed, `gl.getError()=0`; recorded `uResolution` stays at the old size, so the image stretches. |
| Context capabilities | WebGL 2.0, MAX_TEXTURE_SIZE 8192, antialias/preserveDrawingBuffer enabled by replay. With `preserveDrawingBuffer:false` screenshots became identical — output depends on this attribute. |
| Texture load failure | Corrupted data URI produced GL error 1281. After adding a per-frame `gl.getError()` check the recorded failure now switches to the static fallback (`__suidReplayError="GL error during frame: 1281"`). |
| Context loss / restore | `WEBGL_lose_context` loses the context as expected; `restoreContext()` did **not** restore replay (`restored=false`). No automatic recovery — logged as a limitation. |
| Attribute / uniform locations | Stable within a replay (position=0, uv=2); recorded values reapplied exactly. |
| Unsupported GPU resources | No unsupported call in the four effects; compressed textures / samplers / WebGL1 still unverified. |
| Hidden site dependency | Four replay pages ran with every non-`file:` request aborted; 0 requests, 0 errors. |

## WP-2: integration

Priority preserved: **Depth Image recipe → generic recorder → static WebGL frame → static image**.

New files: `content/webgl-recorder.js` (MAIN world, `document_start`), popup
`Arm WebGL Capture` button, background `armWebGLRecorder` (registration + tab reload)
and existing `fetchImageAsDataUrl`/`captureCanvas` handlers. New
`GenericRecorderProcessor` runs after `WebGLLiveProcessor`, before
`CanvasFreezeProcessor`; it skips when a specialized recipe already succeeded and
the static freezes skip replay canvases via `data-suid-generic-replay`.

Each replay embeds the static compositor frame as `<img data-suid-static-fallback>`.
If setup throws or a GL error occurs during a frame, the canvas is hidden and the
static image is revealed — static fallback is never lost.

## WP-3: regression (no recorder armed)

9/9 old cases passed with zero JS errors/warnings: `depth-image` (live recipe,
`live=1`, `generic=0`), `star-burst`, `liquid-swap`, `glass-reveal`, `grain-wave`
(static WebGL), `mesh-lettering`, `glyph-lottery` (iframe full-document),
`comparison-slider` (images + clip-path), `staggered-text` (DOM/CSS).

With recorder armed, the same effects used the generic path (`generic=2`,
`replayFrames` 13–23, `replayError=null`) while `depth-image` kept its recipe.

## WP-4: blind generalization

Three components never used in recorder development or previous tests:

| Component | Extraction | Replay | Visual | Motion | File |
|---|---|---|---|---|---|
| `silk-waves` | standalone | generic live (14 frames) | matched | yes | 264 KB |
| `mosaic-waves` | standalone | generic live (37 frames) | matched | yes | 393 KB |
| `chroma-current` | **full-document (iframe)** | **no** — static freeze only | static frame | no | — |

Extraction success 3/3; replay success 2/3. The one failure is a path limitation:
iframe/full-document extraction does not currently engage the generic recorder.
JS heap while replaying was 7.2–8.0 MB; extracted HTML 264–621 KB.

## Remaining limitations

- No pointer-interactive replay (no pointer-uniform inference in this phase).
- No replay after `loseContext()`/`restoreContext()`.
- Star Burst has a visible seam when looping.
- `uResolution` and other setup uniforms are not recomputed after resize.
- Tailwind CDN tag from the existing Tailwind processor remains in extracted HTML;
  the WebGL replay itself needs no network.
