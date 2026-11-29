# Final Recommendation

Recommendation: **ACCEPT PARTIAL** — CDP is worthwhile as an **optional evidence source**,
not as a core architecture layer and not as a production in-extension runtime dependency.

## What is newly extractable (proved)

- Network request/response metadata: 54 requests on reactbits; SPA route request tied to a
  click; iframe host/child requests.
- WebSocket lifecycle and payloads: `ws-created`, `ws-sent` (`ping-…`), `ws-received`
  (`echo:ping-…`).
- Service Worker registration target after register/message interaction.
- Frame navigation events and `Page.getFrameTree`.
- Console/exception/log events and external parsed script source (46 scripts on reactbits).
- None of these exist in the current Unified Result (verified with full results for ws/sw/spa).

## What remains outside reach

- Component source semantics / reconstruction from minified bundles.
- Runtime closure/state internals, full response bodies (not captured), authenticated or
  cross-origin internals.
- WebGL command-level state — current hooks still required.
- General interactive recovery from new inputs. CDP did not change any extraction strategy
  in the site matrix.

## Is CDP worth becoming a core layer?

**No.** It cannot run as a normal MV3 in-extension capability without `debugger` permission
and user consent, and its main value is evidence, not recovery. Making it core would add a
permission and consent burden without changing extraction outcomes in the tested matrix.

## Optional evidence source?

**Yes.** A future, separately authorized phase could run CDP in a controlled browser session
alongside extraction and append an `observability` evidence block (network refs, WS frames,
SW targets, console errors, frame tree) to the Unified Result. It must remain additive and
fail-open: no CDP → extraction unchanged.

## Smallest architecture change that yields the benefit

A **standalone capture adapter** (not integrated in this phase) that:
1. enables a bounded set of CDP domains in a controlled session,
2. summarizes events (counts + refs, not full bodies),
3. emits an additive evidence object keyed by component ID,
4. never changes strategy selection or recovery status by itself.

## Evidence sufficient for a next implementation phase?

**Partially.** Evidence is sufficient to justify a bounded optional adapter with explicit
acceptance tests (novel evidence fields, fail-open behaviour, overhead cap). It is **not**
sufficient to justify interactive-recovery claims or a core architecture change.

## Final decision map

| Question | Answer |
|---|---|
| New information? | Yes — network, WS, SW, frames, console, script source |
| Practical recovery gain proved? | No — only evidence/dependency classification |
| CDP core layer? | No |
| CDP optional evidence? | Yes |
| Ready for implementation? | For adapter only, with separate authorization |

Stop here as requested; no production implementation was started.
