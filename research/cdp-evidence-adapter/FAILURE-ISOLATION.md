# WP-CDP-06 — Failure Isolation

## Principle

Every adapter entry point is wrapped; failures produce a status and an error string inside
`browserObservability`, never an exception into the orchestrator. The result is built
**before** `takeObservability()` is called, and that call is itself time-bounded (1.5 s)
with a fail-open fallback to `{status:'Disabled'}`.

## Tested cases

| Case | Result | Extraction impact |
|---|---|---|
| Permission denied (real Chrome, production manifest) | `Disabled`, button shows `Permission Denied` | none — `DomCssExtraction`, badge `Partial` |
| Permission not present (unit) | `Permission Required` | none |
| Attach failure (unit) | `Failed`, error recorded | none |
| Unsupported domain (unit) | domain error recorded, other domains still enabled | none |
| Repeated activation (unit/integration) | early return, one session | none |
| Tab closed / navigation / SW termination | not directly provoked; `onDetach` sets `Partial` and adapter remains fail-open | none by design |
| Duplicate events | aggregated in counts; each item has unique `evidenceId` | none |
| Bounded buffer overflow (unit) | 300 items retained, `truncated` count increments | none |
| Cancel before extraction (real Chrome) | `Cancelled`, buffers cleared; extraction still succeeds | none |
| Detach after extraction | automatic in `take()` | none |
| Tab leakage (real Chrome multi-tab) | tab A `Completed`, tab B `Disabled` with empty evidence | none |

## Status guarantees

A CDP failure cannot change strategy, recovery status, or hide an extracted result. Verified
in Chrome: with and without observability, strategy/badge were identical (`DomCssExtraction`
/ `Partial`) on the tested pages.
