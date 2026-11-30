# User Guide — Component Extractor 1.1.0

## Start an extraction
1. Open the toolbar popup.
2. Click **Select Component**.
3. Hover the page: the element under the pointer is highlighted.
4. Click the element. A job is queued with a unique operation ID.
5. Workspace opens (or focuses if already open). You can close the popup immediately.

## Workspace
- **Sidebar**: every job with component name, source site, time, status and thumbnail. Search, filter, sort, retry, cancel and delete are available here.
- **Overview**: counts for total, processing, queued, completed, partial and failed jobs.
- **Selected job**: preview, source, Recovery Report, resources, Advanced Diagnostics and Export.

## Recovery Report
Four independent capabilities are shown: **Structure**, **Appearance**, **Motion**, **Interaction**.
Each uses one status: Verified, Partial, Static, Not Recovered, Unknown or Not Tested.
A static frame is never presented as Verified motion. Generic replay is never presented as recovered interaction unless a new pointer input demonstrably changed the output.

## Component Library
Save a successful or partial result from a job. The Library supports search, categories, reopen, re-export and delete. Failed attempts are not saved as components.

## Export
Use **Export current**, **Export selected** or **Export all eligible completed**. Each export is a standalone HTML file. Failed jobs are skipped and listed in the export report. Filenames are sanitized and collisions get a numeric suffix.

## Optional: WebGL capture and pointer calibration
Use **Arm WebGL Capture** for supported top-level WebGL canvases, then reload when prompted. Use **Arm + Calibrate Pointer** only when you intend to test pointer response. These controls are optional and never required for ordinary DOM/CSS extraction.

## Optional: Browser Observability
**Enable Observability** is evidence-only. It asks for confirmation and the optional debugger permission, records bounded metadata for one extraction, and never sends data anywhere. Denying it does not affect extraction.

## Local data controls
In Settings: **Clear History** removes jobs only; **Delete All Local Data** removes jobs, components and diagnostics.
