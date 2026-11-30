# Component Extractor — Product Experience Specification

**Scope:** RELEASE-COMPLETE-01 user experience. This document is the functional contract for
the two user-facing surfaces: the toolbar **popup** and the **Workspace** page. It defines what
the user sees, what each control does, and how the UI maps to the background message contract.
It intentionally does not describe extraction strategies, shaders, or rendering internals.

**Audience:** Frontend Developers who want to lift a component off a live page and reuse it.
They think in terms of markup, styles, motion, and interactivity — not in terms of capture
pipelines. The copy is direct and literal. Technical explanation lives behind one explicit
disclosure, never in the main reading path.

**Display name:** Every piece of user-visible text uses **Component Extractor**. No other
product name appears in the UI.

---

## 1. Principles

1. **Two surfaces, two jobs.** The popup is an entry point and a status glance, not a results
   viewer. The Workspace is the only place where extractions are inspected, managed, and
   exported.
2. **No code in the popup.** The popup never shows HTML, CSS, strategy names, logs, or shader
   information. It reports counts and offers next actions.
3. **Say what happened, not how.** Result language is capability-based: *structure*, *styling*,
   *motion*, *interaction*. Strategy ids and evidence fields are collapsed under
   **Advanced Diagnostics**.
4. **Honest recovery language.** `Verified`, `Partial`, `Static`, `Not Recovered`, `Unknown`,
   and `Not Tested` are distinct states. A still frame is never called live motion. A recorded
   loop is never called a tested interaction.
5. **Never imply offline independence when a component references an external address.** The UI
   lists external addresses and states that the preview may need a network connection.
6. **Isolation by construction.** The preview iframe uses `sandbox="allow-scripts"` with **no**
   `allow-same-origin` and renders through `srcdoc`. Extracted markup cannot reach the extension
   page or any `chrome.*` API.
7. **One deliberate motion moment.** Panels reveal with a short stagger on first load; status
   changes use small transitions. No decorative animation loops compete with the content.

---

## 2. Surface map

| Surface | Entry | Purpose |
|---|---|---|
| Popup | Toolbar action icon | Start a selection, glance at job counts, open Workspace or Library |
| Workspace | `workspace/index.html`, opened as a singleton tab by the backend | Manage jobs, preview and inspect the selected component, export, browse the Library, change settings |

Workspace views are addressable by URL hash so the popup can deep-link into them:

- `#overview` — dashboard (default)
- `#job/<operationId>` — one extraction
- `#library` — saved components
- `#settings` — data controls and keyboard help

---

## 3. Popup

### 3.1 Shape

A compact card (~360 px). Header: product mark, **Component Extractor**, a one-line tagline,
and a settings gear. Body: exactly one state section visible at a time. Footer: **Open
Workspace** plus a short contextual hint.

### 3.2 State selection

The popup loads `suidJobsList` on open and classifies jobs:

- **Active statuses:** `Queued`, `Processing`, `Awaiting Reload`, `Awaiting Calibration`,
  `Validating`.
- **Finished statuses:** `Completed`, `Partial`, `Failed`, `Cancelled`.

Priority: **active** if any job is active → **completed** if there is at least one finished job
→ **idle** if there are no jobs. A failed call or malformed response is treated as idle and
shows a quiet "Could not load your jobs. Open Workspace to try again." hint; it never shows a
stack trace.

### 3.3 States

**Idle — no jobs yet**

- Product name and tagline.
- `Select Component` — primary action; sends `suidSelectComponent` to start selection in the
  active tab.
- Previous job count: `0 previous extractions.` (or the actual number if the list was empty for
  another reason).
- `Open Workspace`.
- Settings gear → small panel with `Clear history`, `Delete all data`, and
  `More options in Workspace →`.

**Active jobs — something is running**

- Three counts: **Queued**, **Extracting**, **Completed**.
- `Last update: <plain status label>` from the most recently updated job.
- `Start Another Extraction` — sends `suidSelectComponent`.
- `Open Workspace`.
- Settings gear remains available.

**Completed — nothing running, jobs exist**

- Three counts: **Completed**, **Partial**, **Failed**.
- One-line lead: `Your recent extractions are ready in Workspace.`
- `Component Library` — deep-links the Workspace to `#library`.
- `Open Workspace`.

### 3.4 Popup constraints

- No `<pre>`, no code viewer, no HTML/CSS preview, no strategy or shader text.
- Settings uses `suidClearHistory` and `suidDeleteAllData` behind a confirmation.
- Deep-link is delivered by writing `suidWorkspaceRequestedView` to local storage before
  `suidOpenWorkspace`, then also posting an additive `workspaceNavigate` runtime message.
  The Workspace consumes either path. This keeps the fixed backend contract unchanged.

---

## 4. Workspace

### 4.1 Layout

Top bar (brand, view tabs, `Select Component`, `Refresh`, mobile list toggle) above a two-column
body: a fixed-width job sidebar and a fluid main panel. View tabs are **Overview**, **Component
Library**, and **Settings**; selecting a job switches the main panel to the detail view without
changing the active tab.

### 4.2 Sidebar — job list

Each row shows, in reading order:

1. Component name (or `Untitled extraction` when absent).
2. Source site — host parsed from `sourceUrl`, with the full address available on hover/title.
3. Timestamp — relative time with exact time on hover.
4. Status pill — plain label and tone.
5. Thumbnail — shown only when the job supplies an inline image data URL
   (`evidence.thumbnail`, `result.thumbnail`, `screenshot`). Otherwise no thumbnail block is
   rendered; no broken image placeholder and no remote image request.

Row tools: **Cancel** (active jobs), **Retry** (finished jobs with an error or partial result),
**Delete** (all jobs), and a selection checkbox for batch export.

Row-level controls:

- Search input — matches name, source host, and status. `/` focuses it.
- Status filter — `All`, `Active`, `Completed`, `Partial`, `Failed`, `Cancelled`.
- Sort — `Newest`, `Oldest`, `Name A–Z`.

Rows are a roving-tabindex listbox: arrow keys move, `Enter` opens, `x` toggles selection,
`Delete` requests deletion with confirmation.

### 4.3 Main — Overview

A count strip with **Total**, **Processing**, **Queued**, **Completed**, **Partial**, **Failed**.
Below it: a short plain-language sentence summarising the current state (e.g. `2 extractions are
still running.`), a `Start a new extraction` action, and a compact list of the most recent jobs
that reuses the row rendering. A shortcut hint points to `?` for keyboard help.

### 4.4 Main — Selected component detail

Ordered sections:

1. **Preview** — isolated iframe plus a notice line. Controls: `Open in new tab` (opens the
   exported Blob URL), `Reload preview`.
2. **Details** — name, source site, created and updated times, status, selection identity. Plain
   key/value rows.
3. **Recovery Report** — plain sentences built from the four capabilities, followed by
   `What was recovered`, `What is missing`, `Not checked`, and `Known limitations` lists. It
   never prints strategy ids. A `Next step` line appears for `Awaiting Reload`,
   `Awaiting Calibration`, `Partial`, and `Failed` jobs.
4. **Resources** — external addresses found in the extracted HTML, deduplicated and capped for
   reading. Copy: `This component loads files from these addresses. It may look different or
   break without an internet connection.` When none are found: `No external addresses were
   found in the extracted HTML.`
5. **Export** — three actions: `Export this component`, `Export selected (n)`, `Export all
   eligible`. A small report line names anything skipped.
6. **Job actions** — `Retry`, `Cancel`, `Delete`, `Save to Library` (with name and category).
   Only actions valid for the current status are enabled.
7. **Advanced Diagnostics** — a single collapsed `<details>`. Contains selection/executed/applied
   strategy, evidence, diagnostics, raw error codes and retry info as formatted JSON. Technical
   only; nothing here is required to understand the extraction.

**Capability vocabulary:** Structure, Appearance, Motion, Interaction. Each maps to one of
Verified, Partial, Static, Not Recovered, Unknown, Not Tested. Legacy `visual` is read as
Appearance. Missing data is `Unknown`, never silently omitted.

### 4.5 Main — Component Library

Lists saved components with name, category, source site, saved date, and actions `Open source
job`, `Export`, `Remove`. Empty state: `Nothing saved yet. Save a finished extraction from its
detail view.` Save uses `suidLibrarySave {operationId,name,category}`; remove uses
`suidLibraryDelete {componentId}`.

### 4.6 Main — Settings

`Clear history` and `Delete all data` with explicit confirmation, plus a short `Keyboard
shortcuts` disclosure listing the bindings in §7. No toggles that the backend does not support.

### 4.7 Workspace states

| State | Presentation |
|---|---|
| Loading | Skeleton count strip and job rows; `Loading your extractions…` in the status region |
| Empty | `No extractions yet.` with `Select Component` and a pointer to the popup |
| Load failure | `Could not load your jobs.` with `Try again`; no technical error in the main area |
| No job selected | Overview view with counts and a prompt to pick a job from the list |
| Selected job loading | `Loading this extraction…` in the detail area |
| Job unavailable | `This extraction is no longer available.` with `Back to overview` |
| Processing | Status pill `Extracting`; preview area says still working; `Cancel` enabled |
| Awaiting Reload | `Reload the page you selected from, then choose the component again.` |
| Awaiting Calibration | `Finish the pointer calibration on the page, then choose the component again.` |
| Failed | Reason in plain language; `Retry` and `Delete` enabled; export disabled |
| Cancelled | `This extraction was stopped.` with `Retry` and `Delete` |
| Retry in flight | Button label `Retrying…`, disabled until the response returns |
| Delete in flight | Row marked `Deleting…`, removed on success |

---

## 5. Data mapping

Job fields consumed by the UI: `operationId`, `sourceTabId`, `sourceFrameId`, `sourceUrl`,
`componentName`, `componentIdentity`, `createdAt`, `updatedAt`, `status`, `selectedStrategy`,
`executedStrategy`, `appliedStrategy`, `result`, `evidence`, `diagnostics`, `error`, `retryInfo`.

- Source site = `new URL(sourceUrl).hostname`; invalid/missing → `Unknown site`.
- HTML = `result.html` when `result` is an object, or `result` itself when it is a string.
- Capabilities are read from `result.status` / `result.capabilities` with aliases and
  normalised to the six labels above.
- Limitations = `result.knownLimitations` or `result.limitations`.
- Evidence and diagnostics are rendered only inside **Advanced Diagnostics**.
- Thumbnail is optional; absence renders nothing.

---

## 6. Message contract usage

All calls are made through `chrome.runtime.sendMessage` with an `{action, ...payload}` object.
Both pages tolerate `{success:false}` and `chrome.runtime.lastError` without throwing.

| UI action | Message | Expected response |
|---|---|---|
| Popup/Workspace load counts | `suidJobsList` | `{success:true,jobs:[...]}` |
| Open one job | `suidJobGet {operationId}` | `{success:true,job}` |
| Start selection | `suidSelectComponent` | success response |
| Open Workspace | `suidOpenWorkspace` (optional `view`) | `{success:true,tabId}` — singleton, backend handles focus |
| Cancel job | `suidJobCancel {operationId}` | success response |
| Retry job | `suidJobRetry {operationId}` | success response |
| Delete job | `suidJobDelete {operationId}` | success response |
| List library | `suidLibraryList` | success response with `components`/`items`/`library` array (defensive) |
| Save to library | `suidLibrarySave {operationId,name,category}` | success response |
| Remove from library | `suidLibraryDelete {componentId}` | success response |
| Clear history | `suidClearHistory` | success response |
| Delete all data | `suidDeleteAllData` | success response |
| Deep-link Workspace | `workspaceNavigate {view}` (additive, page-to-page via runtime) | no backend handling required |

The Workspace polls `suidJobsList` every 4 seconds while any job is active and refreshes once
when activity ends. It also refreshes on `suidJobsChanged` / `suidJobUpdated` runtime messages if
the backend emits them; absence of those messages is harmless.

---

## 7. Keyboard, pointer and accessibility

| Key | Action |
|---|---|
| `/` | Focus job search |
| `↑` / `↓` | Move through the job list |
| `Enter` | Open the focused job |
| `x` | Toggle selection of the focused job |
| `Delete` / `Backspace` | Request deletion of the focused job |
| `e` | Export the current job |
| `r` | Refresh jobs |
| `Escape` | Clear the search, close a dialog, or return to Overview |
| `?` | Toggle keyboard help |

Shortcuts are suppressed while typing in an input/select/textarea or while a confirmation dialog
is open. Focus rings are visible on every interactive element, all icon-only buttons have
labels, previews have descriptive titles, and the toast region is `aria-live="polite"`.

---

## 8. Responsive behaviour

- ≥ 900 px: sidebar + main grid.
- < 900 px: sidebar becomes a toggleable panel; the main view takes full width; a list toggle
  appears in the top bar.
- < 600 px: counts and detail columns stack, toolbar wraps, badges shrink, and the preview keeps
  a minimum usable height.

---

## 9. Preview isolation and external resources

The preview iframe is declared in markup as:

```html
<iframe sandbox="allow-scripts" title="Extracted component preview"></iframe>
```

`srcdoc` is assigned from the extracted HTML string at runtime. There is **no**
`allow-same-origin`, so the frame has an opaque origin: its scripts cannot read the parent
document, extension storage, or any `chrome.*` namespace. No extension API is injected into the
frame and no bridging script is added to the extracted markup.

External addresses are detected from `src`/`href`/`url(...)` patterns in the HTML and listed in
**Resources** with the network caveat. The UI never claims that such a component works offline.

---

## 10. Export rules

- Output is always `result.html` saved as a `.html` file through a `Blob` and an anchor download.
- `Export this component` uses the current detail job.
- `Export selected (n)` uses checked jobs in the sidebar.
- `Export all eligible` uses every finished job that has HTML.
- **Skipped:** any `Failed` job, any job without HTML, and any job still in an active status.
  Skipped items are named in a UI report with the reason (`Failed`, `No HTML`, `Still running`).
- Filenames are lowercase, non-alphanumerics collapsed to hyphens, trimmed, capped, and suffixed
  with a short id. A session-level used-name set appends `-2`, `-3`, … to avoid collisions.
- No framework-specific branch: React/Vue/Svelte/etc. are not detected or named in export code.

---

## 11. Non-goals

- No extraction, strategy, shader, or raw-code display in the popup.
- No framework-specific export handling.
- No claim of offline playback for components with external addresses.
- No browser test automation in this work stream; integration and validation are performed by
  the owning agent.

---

## 12. Assumptions for integration

1. The background contract is implemented exactly as listed in §6; extra fields (`view`) are
   ignored by handlers that do not need them.
2. `suidLibraryList` may return its array under `components`, `items`, or `library`; all three
   are accepted.
3. `result` may be either an HTML string or an object; both are supported.
4. Capability statuses may be stored with legacy names (`visual`) or spacing variants
   (`NotRecovered` / `Not Recovered`); both are normalised.
5. The deep-link uses local-storage handoff plus an additive `workspaceNavigate` message so it
   works without changing the fixed backend message set.
6. Manifest display name and toolbar title are owned by another agent; this specification and
   all UI files use **Component Extractor** as the display name.
