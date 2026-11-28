# WP-EI-09 — UX Proposal

Today the popup shows only a `<pre>` with HTML text (`popup/main.js:12-16`) and a toast
(`inspector.js:96-118`). The result card must answer the user's questions without becoming
a debug console.

## Result card (default view)

```
┌───────────────────────────────────────────────┐
│ Depth Image                        PARTIAL    │
│ WebGL2 · Live recipe                           │
│                                               │
│ ✓ Appearance            verified              │
│ ✓ Motion                verified              │
│ ✓ Offline               verified              │
│ — Interaction           verified (cursor)     │
│                                               │
│ Copied as: HTML + inline WebGL replay          │
│ [Copy HTML]  [Download .html]  [Diagnostics ▾] │
└───────────────────────────────────────────────┘
```

Second example (unarmed Star Burst):

```
┌───────────────────────────────────────────────┐
│ Star Burst                          STATIC    │
│ WebGL2 · Static frame recovery                │
│                                               │
│ ✓ Appearance            verified              │
│ — Motion                not recovered          │
│ — Interaction           not recovered          │
│ ✓ Offline               verified              │
│                                               │
│ ⓘ Live capture requires Arm + Reload          │
│ [Arm WebGL Capture]  [Diagnostics ▾]           │
└───────────────────────────────────────────────┘
```

## Questions answered by the card

| User question | Where |
|---|---|
| What technology was detected? | badge line (`WebGL2`, `DOM/CSS`, `Iframe`, `SVG?`) |
| Which method was used and why? | subtitle + one-line reason in Diagnostics |
| What was recovered? | capability rows with explicit status |
| What was lost? | rows marked `not recovered` + "Limitations" line |
| Is it offline? | Offline row |
| Does it need Arm + Reload? | inline notice + Arm button (only when WebGL2 Detected and no log) |
| Did a fallback happen? | Diagnostics timeline |
| Is there a better option? | Diagnostics "Possible next step" (e.g. "Arm to capture live replay") |

## Status display rules

- Use capability-level statuses from `RESULT-SCHEMA.md`; never a single green "Success".
- `Static` is a distinct, visually neutral state — not green, not red.
- `NotRecovered` must be explicit, not omitted.
- `RequiresReload` appears only when the WebGL recorder is not armed but could help.
- `Failed` shows the reason code and a retry action.

## Diagnostics panel (collapsed by default)

```
Detected:   WebGL2 (high) · CSS (medium, unconfirmed)
Strategy:   GenericWebGLReplay
Why:        WebGL2 Detected; recorder log present; no recipe matched
Skipped:    SpecializedRecipe — no recipe precondition
Timeline:   GenericWebGLReplay → ReplayFailure (GL 1281)
            StaticWebGLRecovery → Verified
Evidence:   original.png / extracted.png · 38 KB log · 429 KB output
Limits:     recorded motion only; uResolution fixed at capture size
```

No raw HTML in the default view; the existing `<pre>` moves under Diagnostics / "Source".

## Suggested affordances

- Badge colours: Verified (green), Static (grey), Partial (amber), Failed (red),
  Unknown/NotTested (outline).
- One primary action (`Copy` / `Download`), secondary `Arm WebGL Capture` shown only when
  applicable, tertiary `Diagnostics`.
- Keep the existing copy/download handlers (`popup/main.js:26-44`) untouched; add a
  summary above the existing result container, do not replace it.
- Do not auto-arm on every page: registration is global (`background.js:85-92`) and a
  reload would disturb the user. Prompt only when a WebGL canvas is Detected.

## Non-goals

No debug dashboard by default, no raw GL logs in the main view, no claim that a recorded
loop is an interaction, no per-site presets in UI.
