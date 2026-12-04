# FIREFOX-PORT-01 — AMO Listing Preparation

**Status: PREPARED — NOT SUBMITTED.** No AMO account credentials were available or authorized in this environment, and this document deliberately contains no credentials. Submission is the owner's final step (see §6).

## 1. Listing fields

| Field | Value |
|---|---|
| Name | Component Extractor |
| Add-on ID | `component-extractor@xlron01` (from `browser_specific_settings.gecko.id`) |
| Version | 1.1.0 |
| Category | Other (recommended) — developer tool for extracting UI components |
| Tags | developer tools, web development, ui, extractor, chrome-extension-port |
| Homepage | https://github.com/Xlron01/Component-Extractor |
| Support email | (owner to provide — not invented here) |
| Source code | public GitHub repository (linked above) |
| License | (owner to confirm — no LICENSE file exists in the repository yet; see note §7) |

**Short description (≤ 250 chars):**
Select any element on a page, extract it as a standalone HTML component, manage all extractions in one local Workspace, preview and export. 100% local — no account, no backend.

**Full description:** see §2 (paste-ready).

## 2. Full description (paste-ready)

Component Extractor lets you point at any element on a web page and take it with you: the selected component is captured as standalone HTML you can open offline, with its CSS, CSS variables, fonts and layout context preserved.

A single local Workspace keeps every extraction organized: a job queue with search/filter/sort, sandboxed previews, an honest Recovery Report (Structure, Appearance, Motion, Interaction — each with an explicit status), a Component Library for the results worth keeping, and one-click export of one, several, or all eligible components.

Extraction strategies: DOM/CSS with scoped styles, Shadow DOM (open/nested), CSS animations, Canvas-2D static capture, WebGL recorded replay for top-level canvases, and optional pointer-response calibration. Cases that cannot be recovered are reported honestly — never presented as recovered.

Everything runs locally in your browser profile. There is no account, no backend, and no telemetry.

## 3. Screenshots (owner action — real Firefox)

Take in real Firefox 161+ (NOT reused from Chrome):
1. Workspace with several completed jobs (sidebar + overview).
2. A preview of an extracted component with the Recovery Report visible.
3. The Component Library.
4. Export report after exporting a component.

(Minimum 1 screenshot; recommended 3–4. Must be from this extension on Firefox, per AMO rules.)

## 4. Permissions justifications (paste-ready)

| Permission | Justification |
|---|---|
| `activeTab` | Access the page the user is extracting from, only after the user starts a selection or a capture |
| `scripting` | Inject the element inspector and the extraction pipeline into the selected page |
| `storage` | Store extraction metadata, arming flags and the Component Library locally in the browser profile |
| Host access (`<all_urls>`) | Extract components from any page the user chooses |

Data collection: **none** — declared as `data_collection_permissions.required: ["none"]`. All data stays in the local browser profile; see `docs/firefox/PRIVACY.md`.

## 5. Submission notes for reviewers

- Firefox 140+ minimum; verified on Firefox 161.0 Release.
- No `debugger` permission (Chrome-only observability is not shipped on Firefox).
- Static content scripts: recorder at `document_start` in the MAIN world, plus an isolated-world arming gate (both listed in the manifest).
- WebGL iframe recovery is an explicit, documented unsupported case; closed Shadow Roots unsupported.

## 6. Owner submission steps (exact)

1. Sign in to https://addons.mozilla.org/developers/ (AMO Developer Hub).
2. **Submit a New Add-on** → **On a self-hosted site / or upload file**: upload `component-extractor-firefox-1.1.0.zip` (the exact artifact whose SHA-256 is in `docs/firefox/TEST-REPORT.md` / the GitHub release).
3. Paste the fields from §1–§2, attach the Firefox screenshots from §3, and the justifications from §4.
4. Complete 2FA when prompted.
5. After review, record the AMO add-on URL/ID and publication state in `docs/firefox/TEST-REPORT.md` and the final report.

AMO signs the artifact; self-distributed builds require signing as well (Release/Beta channels).

## 7. Open items for the owner

- **LICENSE file**: the repository has no license yet; AMO requires source-availability clarity for listed add-ons. Add a LICENSE (e.g., MIT) before submission if that is the intent.
- **Support contact**: provide a real email or issue-tracker URL for the listing.
- **Store listing text polish**: optional.