# Installation — Component Extractor 1.1.0

## Chrome / Chromium
1. Download `component-extractor-1.1.0.zip` from the GitHub Release, or clone this repository.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select:
   - the extracted ZIP folder (the one containing `manifest.json`), or
   - the repository root for a development build.
5. Confirm the extension name **Component Extractor** appears in the toolbar.

For a Store install (when available), install from the Chrome Web Store listing instead; no Developer mode is needed.

## First run
- Click the toolbar icon.
- Click **Select Component**, then click an element on the page.
- The Workspace opens automatically. Popup does not need to stay open.

## Upgrading from 1.0.0
Load the new unpacked folder over the old extension. Local 1.0.0 results are migrated into the new Job Manager. No data is silently deleted. Verify in Workspace that previous jobs appear under History.
