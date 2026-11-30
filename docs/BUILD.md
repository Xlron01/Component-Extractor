# Build Instructions — 1.1.0

No bundler or dev server is required.

```
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\build-release.ps1
```

The script reads `manifest.json`, enforces a runtime allowlist, copies only shipping files into `component-extractor-1.1.0/`, creates `component-extractor-1.1.0.zip`, and prints the SHA-256.

Shipping allowlist: `manifest.json`, `background.js`, `background/*`, `assets/icon*.png`, `content/*` runtime JS/CSS, `popup/*`, `workspace/*`.

Excluded: `tests/`, `research/`, `docs/`, `scripts/`, dev HTML fixtures, `.git`, node_modules, local profiles.

Every manifest reference is checked before packaging. The ZIP contains `manifest.json` at its root and is the exact artifact used for real-Chrome verification and GitHub Release.
