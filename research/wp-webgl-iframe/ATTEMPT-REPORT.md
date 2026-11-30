# WP — Bounded WebGL iframe Recovery — Attempt Report

## Decision
**REJECT (bounded attempt failed).** No production change was retained. The repository is back at the final-acceptance baseline `bfaf32e438fa2dad9b4842dd44ac00a5add9296a`.

## What was tried (all within the allowed boundaries)
1. Extended the existing recorder registration with `allFrames: true` and `matchOriginAsFallback: true` (no new permission, no new recorder).
2. Allowed the existing `GenericWebGLRecorder` planner rule for `same-origin`/`srcdoc` frames when a readable recorder log exists; cross-origin stayed rejected.
3. Reused `GenericRecorderProcessor` on the iframe document inside `extractFullDocument()` before the existing static freeze, and added additive frame/recorder diagnostics.
4. Added a small document_start bootstrap (isolated world) that injected the **same** `content/webgl-recorder.js` into `about:blank`/`srcdoc` frames when armed.
5. Rebuilt srcdoc/about:blank preview frames with the recorder injected at document start, preserving the original frame marker for diagnostics.

## Why it failed — exact evidence
- `chrome.scripting.registerContentScripts` rejected the manifest-style key `all_frames`: `Unexpected property: 'all_frames'`. Corrected to `allFrames`; registration then succeeded (`allFrames:true`, `matchOriginAsFallback:true`, `world:MAIN`, `runAt:document_start`).
- On `chroma-current`, the preview iframe is **same-origin but has no `src` and no `srcdoc`** — it is an `about:blank` frame whose content is written by the parent app. Real extension runs after arming showed:
  - top frame recorder: present;
  - iframe recorder state: initially absent with URL registration; present only after additional bootstrap injection, with `drawCount ~1500–2000` and `contexts: [{type:"webgl2"}]`;
  - however the recorder dump node was never created: `dumped:false`, `logNode:false`, `stateLog > 0` but readable `log:0` even after dispatching `__suid_dump_webgl__` inside the iframe main world.
  - Consequence: `gatherSignals` could not see a recording log, so the planner correctly fell back; every targeted artifact had `data-suid-canvas-freeze` and no `data-suid-generic-replay`.
- Runtime injection into all frames did produce a large log (`~20,650` entries, `1,562` draws), but method histogram showed **zero** `createShader`, `shaderSource`, `linkProgram`, `createBuffer`, `texImage2D`. The existing replay builder needs setup commands to map programs/buffers/textures; this log cannot produce a working Replay Artifact without expanding instrumentation, which is forbidden.
- Real extension strategy never changed: chroma-current armed → `IframeRecovery`, badge `Static`, `markers.generic:false`, `markers.frozen:true`, `recorderInjected:true`, `registrations:1`.

## Case-by-case outcome
| Case | Correct behaviour | Result of attempt |
|---|---|---|
| Same-origin URL iframe | log readable via allFrames registration; replay possible in principle | Not proven end-to-end; change reverted |
| Same-origin about:blank / chroma-current | recorder inside frame + replay artifact | **Failed** — no readable dump node |
| Cross-origin iframe | unsupported; static iframe fallback | Kept unsupported; no log transfer |
| Multiple iframes | per-frame identity required | Design added but not proven; reverted |
| Iframe with multiple canvases | first canvas replay + static rest (existing builder limit) | Not reached |
| Iframe without WebGL | unchanged IframeRecovery | Unchanged |
| Recording not armed / incomplete | static fallback + clear limitation | Planner rule implemented but reverted with the rest |
| Transfer failure | static fallback | Observed on chroma-current |
| Replay failure | static fallback image in existing builder | Not reached |
| Iframe removed during extraction | capture fails safely | Existing freeze path retained |
| Missing permission/capability | no new permission; fallback retained | Complied |

## Remaining limits
- The existing recorder must be injected at `document_start` **in the same frame realm that will own the WebGL context**. URL-based registration cannot reach about:blank frames, and post-load injection misses shader/program setup without new instrumentation.
- No reliable, permission-free frame-ID bridge was found to inject into a newly created iframe before its WebGL initialization. Using `webNavigation`/CDP would violate the limits, so work stopped here.
- `chroma-current` remains `IframeRecovery` / `StaticFrame`. No claim of replay execution is made.

## Evidence (outside repository)
Path prefix: `C:\Users\ahmed\AppData\Local\Temp\opencode\site-inspect\final-css-shadow\`
- `wp-chroma-first.txt`, `wp-chroma-second.txt`, `wp-chroma-third.txt`, `wp-chroma-fourth.txt` — real extension runs.
- `wp_chroma_probe.js`, `wp_chroma_probe` output — recorder state/dump evidence.
- `wp_runtime_inject.js`, `wp_temp_probe.js`, `wp_click_probe.js`, `wp_frame_attrs.js`, `wp_html_head.js` — frame/context diagnostics.
- `debug_arm.js` — content-script registration error and corrected registration.

Production files were restored exactly; no unrelated scope was changed. Proceed to Final Acceptance only.
