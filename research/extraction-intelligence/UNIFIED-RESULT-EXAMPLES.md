# Unified Result — Real Examples

Condensed from `site-inspect/intel/results.json` and `results-broken.json`.
All examples keep top-level `html`, `css`, `mode` for existing consumers.

## 1. Depth Image (armed) — recipe wins

```json
{
  "schemaVersion": 1,
  "componentId": "c-...",
  "source": { "url": "https://pro.reactbits.dev/docs/components/depth-image", "frame": "none" },
  "detection": { "technologies": [
    { "name": "DOM", "state": "Detected" },
    { "name": "CSS", "state": "Detected" },
    { "name": "WebGL2", "state": "Detected" },
    { "name": "MixedRendering", "state": "Detected" }
  ], "confidence": "high" },
  "strategy": { "selected": "SpecializedLiveRecipe",
    "selectionReason": "recipe matched and its inputs are available",
    "eligible": ["SpecializedLiveRecipe", "GenericWebGLRecorder", "StaticWebGLRecovery", "DomCssExtraction", "StaticImageRecovery"],
    "exclusiveWith": ["GenericWebGLRecorder", "StaticWebGLRecovery"] },
  "status": { "component": "Partial", "visual": "Not Tested", "motion": "Verified",
              "interaction": "Partial", "offline": "Partial", "runtime": "Verified" },
  "evidence": { "htmlBytes": 344931, "markers": { "recipe": true, "generic": false, "frozen": false },
                "detectionConfidence": "high", "runtimeProbeCompleted": true },
  "knownLimitations": ["CSS keyframes not verified (not harvested by current engine)"],
  "html": "…", "css": "", "mode": "standalone"
}
```

Interpretation: motion was observed in the runtime probe; interaction is only `Partial`
because a pointer handler exists but was not driven by new input.

## 2. Star Burst (unarmed) — no live claim

```json
{
  "strategy": { "selected": "StaticCanvasRecovery",
    "selectionReason": "canvas present with unobserved context; static compositor frame is the safe recovery",
    "requiresReload": true,
    "missingRequirements": ["recorder log (Arm WebGL Capture + reload)"],
    "rejected": [{ "strategy": "GenericWebGLRecorder", "failure": "MissingRuntimeState" }] },
  "status": { "component": "Requires Reload", "visual": "Not Tested", "motion": "Static",
              "interaction": "Not Recovered", "offline": "Verified", "runtime": "Verified" },
  "knownLimitations": ["canvas drawing context not observed", "static frame; motion and interaction not recovered"]
}
```

## 3. Star Burst (armed) — recorded replay, not interaction

```json
{
  "strategy": { "selected": "GenericWebGLRecorder",
    "selectionReason": "WebGL2 detected; recorder log present; top-level frame",
    "rejected": [{ "strategy": "SpecializedLiveRecipe", "reason": "no recipe precondition matched" }] },
  "status": { "component": "Partial", "motion": "Verified", "interaction": "Not Recovered",
              "offline": "Partial", "runtime": "Verified" },
  "knownLimitations": ["recorded replay only; new input not re-simulated"],
  "evidence": { "runtimeFramesAdvanced": true, "markers": { "generic": true, "staticFallback": true } }
}
```

## 4. Corrupted texture — reported failure with fallback

```json
{
  "status": { "component": "Failed", "runtime": "Failed", "motion": "Static",
              "interaction": "Not Recovered", "offline": "Partial" },
  "fallbacksAttempted": [
    { "strategy": "SpecializedLiveRecipe", "outcome": "Rejected" },
    { "strategy": "GenericWebGLRecorder", "outcome": "Failed", "reason": "GL error during frame: 1281" },
    { "strategy": "StaticImageRecovery", "outcome": "Applied",
      "reason": "static fallback revealed after replay error" }
  ],
  "failureReasons": ["ReplayFailure"]
}
```

## 5. Chroma Current — iframe context, no replay claim

```json
{
  "detection": { "technologies": ["DOM:Detected", "CSS:Detected", "WebGL2:Detected", "MixedRendering:Detected"] },
  "strategy": { "selected": "IframeRecovery",
    "rejected": [{ "strategy": "GenericWebGLRecorder", "failure": "FrameContextBypass" }] },
  "status": { "component": "Static", "motion": "Static", "interaction": "Not Recovered" },
  "knownLimitations": ["iframe document bypasses generic WebGL replay"]
}
```
