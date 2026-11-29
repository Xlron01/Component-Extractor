# Capability Matrix

Statuses: **Yes** (tested), **Partial** (tested with limits), **No** (tested absent),
**Unknown** (not tested). Offline/replay columns refer to evidence, not to source-level
reconstruction.

| Information type | Extractable? | Layer | Link to element? | Link to user input? | Save/replay offline? | New-input interaction? | Limits / security | Cost / overhead |
|---|---|---|---|---|---|---|---|---|
| Source Code | Partial | CDP Debugger `getScriptSource` (46 external scripts on reactbits; inline script on local) | Partial (script URL/initiator) | No | Possible as text, not executed semantics | No | Only scripts parsed in debugged session; no decompilation claim; minified bundles remain opaque | 1 extra CDP domain; source text can be large |
| Runtime State | Partial | CDP Runtime console/exceptions + `evaluate`; current pointer model | Partial | Partial (pointer model only) | Partial (serialized state) | No general state recovery | No access to closures/internal JS objects without explicit instrumentation | low per event |
| Network Data | **Yes** | CDP Network (54 requests reactbits; `/api/route?r=detail` SPA) | Partial (initiator stack) | Partial (timestamp) | Yes (URLs/headers/bodies if captured) | No | CORS/auth not bypassed; bodies need explicit `getResponseBody`; only debugged session | 54 events / 192 KB JSON on reactbits |
| DOM/CSS State | **Yes** | current flattening + CDP DOM mutations | **Yes** | Partial | Yes (already in output) | No | computed style only; pseudo/keyframes partially | already in product path |
| Visual Output | **Yes** | screenshots + canvas readback | Yes (rect) | Yes (paired controls) | Yes as image | No | visual diff ≠ semantic recovery | screenshot cost moderate |
| Interaction Behavior | Partial | pointer events in current recorder; CDP input not used | Partial | **Yes** via timestamps | Partial (recorded path) | Partial only for proven numeric-uniform cases | no universal interaction; no new WebGL state channel found | pointer log small |
| Reconstructed Behavior | Partial | current replay + recipes/pointer response | Yes (artifact) | Partial | Yes (offline artifact) | Partial (proven cases only) | static fallback remains for unsupported; no source semantics | replay cost measured earlier |

## Overlap findings

- Network + WS + SW + console evidence is **new** relative to current result schema: full
  current results for ws/sw/spa had no `network`, `webSocket` or `serviceWorker` fields.
- DOM mutation timeline is new but overlaps DOM snapshot semantics.
- CDP provides no WebGL call observation; current hooks are required for canvas components.
- Script source from CDP does not directly enable component reconstruction: it is minified
  third-party bundle code, not a reusable component model.

## Not tested / Unknown

- `Network.getResponseBody` payload contents for arbitrary requests.
- CDP `Debugger.pause` / call-stack inspection during interaction.
- Cross-origin iframe internals, authenticated sessions, WebGPU.
