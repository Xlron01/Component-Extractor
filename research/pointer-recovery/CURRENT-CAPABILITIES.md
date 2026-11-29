# WP-PB-01 — Current Capabilities (from code, not README)

Baseline: HEAD `44e5284`, working tree clean, 8 operational-verification docs present.
Files inspected: `content/webgl-recorder.js`, `content/extractor.js`,
`content/intelligence-core.js`, `content/intelligence.js`, `tests/intelligence.test.js`.

## 1. How is a uniform recorded now?

Every WebGL prototype method in the `METHODS` list (`webgl-recorder.js:59-74`) is wrapped
(`:76-95`). A uniform setter such as `uniform1f` is logged as:

```json
{ "m": "uniform1f", "a": [{ "__obj": 16 }, 3.371], "r": null, "t": 4660 }
```

`a[0]` is the numeric id of the `WebGLUniformLocation`; the rest are the raw values.
Typed-array arguments are base64-serialised (`:30-36`). **The uniform name and program
id are not attached to this entry** — they exist only in the separate
`getUniformLocation(programId, name)` entry with its result id.

## 2. Is a uniform value bound to a program / draw call?

- **Program**: indirectly. `useProgram({__obj:id})` is logged, and
  `getUniformLocation` entries carry a program id, so a static join is possible. No
  runtime linkage is stored on the setter entry itself.
- **Draw call**: no. `drawArrays/drawElements` are separate log entries with no
  reference to the most recent uniform setters.
- **Canvas**: `contexts[]` records `{canvasId, type}` from `getContext` (`:16-28`), but
  GL object ids and uniform entries do not carry `canvasId`. Multiple canvases cannot be
  separated from the log alone.

## 3. Is the original uniform name kept?

Yes, but only in `getUniformLocation` entries: `a = [programObj, "uLight"]`. The replay
builder uses location ids, not names (`extractor.js:618-622`). No name-based decision is
made by production code.

## 4. Multiple setter calls in one frame?

All calls are appended in temporal order with only a millisecond timestamp. There is no
frame index. If a uniform is set twice in a frame, both entries are preserved, but an
analyst must infer frames from `clear`/draw boundaries. Last-write-wins is implicit in
replay (`SETUP.forEach(run)` / per-frame `run()`), as in WebGL itself.

## 5. Setter order?

Yes — the log array is a strict append-only sequence, replayed in the same order
(`extractor.js:596-637`). This is the strongest existing capability for causal analysis.

## 6. Animation timing?

`performance.now()` ms per call only. Frame grouping in the replay builder is inferred:
a new frame starts at each `clear` call (`extractor.js:588-593`). No RAF callback marker,
no delta-time value, no simulation time in the log. Values such as `uTime` are captured
as ordinary uniforms.

## 7. Can a pointer event be tied to a frame or draw call?

**No.** The production recorder has no pointer listener at all (verified by grep: no
`pointer`/`mice` in `webgl-recorder.js`). The earlier research prototype
`site-inspect/recorder.js` had a `mice` array, but it was never part of production and
had only `{clientX, clientY, timestamp}` — no canvas rect, DPR or target. No existing
data can establish pointer→frame linkage.

## 8. Does the system know which canvas owns an input?

Partially: `getContext` hook records canvas ids and context types, but neither uniform
calls nor draw calls carry a canvas id. Input events are not recorded. Therefore
multi-canvas attribution is **not supported** today.

## 9. Can a new uniform value be injected without breaking frame replay?

The generated replay script has a single `run(entry)` dispatcher
(`extractor.js:618-622`) that maps location ids and calls `gl[e.m](...)`. A prototype can
wrap `run()` and substitute values for selected location ids before the call; every
other entry and frame boundary is untouched. Production replay has no public override
hook, so this requires a prototype build, not an engine edit.

## Summary of gaps for pointer inference

| Needed | Present? |
|---|---|
| Ordered uniform setter log | Yes |
| Uniform name + program joinable | Yes (static join only) |
| Per-frame timestamps | No (only per-call ms) |
| Pointer event log | No (research prototype only, minimal) |
| Canvas rect / DPR / viewport at event | No |
| Draw-call linkage | No |
| Runtime override hook | Prototype-only |
| Evidence store for causal claims | No (`extractionEvidence` stores capability summaries only) |

Nothing in current code proves a uniform is pointer-driven. Any such claim must come
from the new controlled experiments, not from uniform names.
