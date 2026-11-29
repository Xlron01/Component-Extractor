# WP-SCE-03 — Input-to-GPU Timeline

Unified timeline: every GPU call carries `seq`, `frame`, `program`, `ctx`, `t`, and
`input` (the pointer-event sequence number at call time). Pointer events carry `seq`,
coordinates, canvas bounds, DPR, viewport, scroll, frame and timestamp.
Example slice: `evidence/timeline-sample.json`.

## Example: pointer (216,450) → next 12 calls (scenario B, trial 1)

```
input seq=5, client=(216,450), t=2908, frame=87
  seq 14980 disable          program 29  input 5
  seq 14981 useProgram       program 11  input 5
  seq 14982 getUniformLocation("uTexel")
  seq 14983 uniform2f uTexel [0.005376, 0.008620]
  seq 14984 activeTexture
  seq 14985 bindTexture obj 34
  seq 14986 getUniformLocation("uVelocity")
  seq 14987 uniform1i uVelocity [0]
  seq 14988 viewport
  seq 14989 bindFramebuffer obj 43
  seq 14990 bindVertexArray
  seq 14991 drawArrays(0,3)
```

The same 12-call pattern, with the **same argument values**, follows pointer events at
(720,450) and (1224,450) in frames 108 and 128. The `input` field proves the calls happened
*after* a pointer event; identical values at different pointer coordinates prove they are
not *dependent* on that event.

## Timeline rules applied

1. Temporal proximity (`input` number or <250 ms) is not treated as causality.
2. A channel is dependent only if its arguments change reproducibly with pointer position
   across controlled interventions and repeat trials.
3. Frame index and draw sequence allow alignment across trials independently of wall time.

## Observed timeline structure for light-follow

The timeline is a repeating multi-pass simulation: disable → program switch → `uTexel`
constant → sampler bind → `uVelocity` 0/1 toggle → viewport → FBO bind → VAO bind → draw.
It advances with frames regardless of pointer activity. No call in the timeline carries
pointer coordinates or pointer-derived bytes.
