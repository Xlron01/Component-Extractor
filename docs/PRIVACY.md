# Privacy — Component Extractor 1.1.0

## Data processed locally
- Page DOM, computed styles, images and WebGL command logs needed for the component you select.
- Job records: operation ID, source tab/frame, sanitized source reference, component name/identity, timestamps, status, result HTML, diagnostics and evidence.
- Component Library entries you explicitly save.
- Optional observability metadata: URL endpoints, query-key names (values redacted), frame/script metadata, console event counts.

All of the above is stored locally in the Chrome profile (IndexedDB for large artifacts, chrome.storage.local for small metadata). There is no account, backend or cloud sync.

## Network activity
- Ordinary DOM/CSS extraction is local. Extracted pages may reference optional CDN scripts (Tailwind, Unicorn) that were present in the source page; these are reported as external dependencies and are not required for verified core behavior.
- Asset and Unicorn scene fetches use HTTP(S) only and validate redirects. No extraction payload is uploaded.
- Browser Observability performs **no network requests**.

## Permissions
- `activeTab`, `scripting`, `storage`: required for the product.
- `debugger`: optional, requested only after an explicit observability action; denial is fail-open.

## Sensitive data
- Diagnostics redact query values, fragments and token-like path segments.
- Observability stores no message bodies, cookies, tokens or response bodies.
- The extraction result can contain the source page's text and resources by design; treat exported HTML like any captured page content.

## User controls
Settings → **Clear History** and **Delete All Local Data** remove locally stored records. Extension removal also removes its profile storage.
