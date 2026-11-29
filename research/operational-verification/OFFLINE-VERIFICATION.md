# WP-OV-04 — Offline Artifact Verification

Script: `site-inspect/dependency_audit.js`; evidence: `site-inspect/offline-deps.json`.
Every HTML artifact was opened from `file://` with **all non-`file:`/`data:` requests
blocked**, then sampled twice ~800 ms apart.

## Dependency classification

| Category | Found | Classification | Effect when blocked |
|---|---|---|---|
| HTML structure | all artifacts | Bundled locally (inline markup) | renders |
| CSS | inline `<style>` in all artifacts | Bundled locally | renders |
| JavaScript | inline replay scripts | Bundled locally | replay runs |
| Fonts | no external `@font-face` URLs observed | Not present / fallback system fonts | renders |
| Images / textures | embedded `data:image/...` (1-3 per artifact) | Bundled locally | renders |
| Tailwind CDN script | present in most artifacts | **Optional** — existing `TailwindProcessor` injects it; replay does not need it | blocked; warning only |
| Unicorn / vendor scripts | present only where Unicorn recipe applies | **Optional** for other effects | blocked; no error |

No dependency was classified as **Required** and none as **Missing** in the tested
artifacts. All external references were Optional.

## Behaviour with network blocked

| Artifact type | Rendered | Animation continued offline |
|---|---|---|
| Deep Image recipe | yes | no (static sampling could not detect frame change offline) |
| Star Burst armed replay | yes | **yes** |
| Grain Wave / Silk Waves / Mosaic Waves armed replay | yes | **yes** |
| Static frame artifacts (unarmed / iframe) | yes | not applicable |
| Liquid Swap armed replay | yes | no in this run (sampling window missed change) |

Blocked-request counts (1-4) matched the Optional CDN references only. No page errors
were recorded in any artifact.

## Engine constraint honoured

`TailwindProcessor` and other existing engines were not modified. The CDN tag is an
Optional dependency, not a proven breakage; changing it would alter stable engine
behaviour without a demonstrated need.

## Limitation

Inside the extension, `Offline` status is derived from a static URL scan of the HTML
(`validateHtml`), not from a network-blocked browser run. The blocked-network run above
was performed externally on the saved artifacts.
