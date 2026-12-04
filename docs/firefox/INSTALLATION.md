# Installing Component Extractor on Firefox

## Option 1 — AMO (recommended, when published)

Install from the Mozilla Add-ons (AMO) listing: no Developer mode, automatic updates, and the release matches the tested artifact.

## Option 2 — temporary install for testing (about:debugging)

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` from the unpacked Firefox build (`dist/firefox/`) or the packaged `component-extractor-firefox-1.1.0.zip` — Firefox accepts the ZIP directly.
4. The toolbar button **Component Extractor** appears. The add-on stays until Firefox restarts.

## Option 3 — build from source

```
npm install          # only for the test harness (ws)
npm run build:firefox
```

Produces `dist/firefox/` (loadable as above) and `dist/component-extractor-firefox-1.1.0.zip` + `.sha256`.

## Requirements

- Firefox **140.0+** (declared `strict_min_version`; the data-collection declaration used by this build requires 140+).
- Verified on **Firefox 161.0 Release**. Firefox ESR was not available on the verification machine — see TEST-REPORT.

## Upgrading

Replace the unpacked folder or ZIP with the new build. IndexedDB data carries over; the Chrome→Firefox data stores are separate.

## Known on-install notes

- Firefox users can revoke site access per site at any time; extraction then fails with a clear reason and recovers when access is re-granted.
- `debugger` (Browser Observability) is not requested and not available on Firefox; extraction is unaffected.