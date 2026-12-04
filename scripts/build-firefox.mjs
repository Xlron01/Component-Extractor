#!/usr/bin/env node
// Component Extractor — Firefox build (FIREFOX-PORT-01, Phases C & K).
//
// Produces dist/firefox/ from build/manifests/firefox.manifest.json:
//   - validates the Firefox manifest against the accepted Chrome manifest
//     (identity, version, permissions, popup parity — drift fails the build),
//   - copies only the runtime allowlist (same policy as docs/BUILD.md),
//   - verifies every manifest-referenced file exists,
//   - stamps BUILD-INFO.txt with the exact source commit,
//   - writes a deterministic component-extractor-firefox-<version>.zip + SHA-256.
//
// Chrome artifacts and the published v1.1.0 ZIP are never read or rewritten.
// Pure Node, zero dependencies, no PowerShell, no dev server, no machine paths.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipStore, sha256Hex } from './lib/zip-store.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHROME_MANIFEST = join(ROOT, 'manifest.json');
const FIREFOX_MANIFEST_SRC = join(ROOT, 'build', 'manifests', 'firefox.manifest.json');
const DIST = join(ROOT, 'dist');
const DIST_FIREFOX = join(DIST, 'firefox');
const MANIFEST_NAME = 'manifest.json';

function fail(msg) { console.error('BUILD FAILED: ' + msg); process.exit(1); }

// ── 1. manifests ─────────────────────────────────────────────────────────────
const chromeManifest = JSON.parse(readFileSync(CHROME_MANIFEST, 'utf8'));
let firefoxManifest;
try {
  firefoxManifest = JSON.parse(readFileSync(FIREFOX_MANIFEST_SRC, 'utf8'));
} catch (err) { fail('cannot read ' + relative(ROOT, FIREFOX_MANIFEST_SRC) + ': ' + err.message); }

const version = firefoxManifest.version;
if (firefoxManifest.manifest_version !== 3) fail('Firefox target must use manifest_version 3');
if (firefoxManifest.name !== chromeManifest.name) fail('name drift vs Chrome manifest');
if (String(firefoxManifest.version) !== String(chromeManifest.version)) fail('version drift vs Chrome manifest');
if (firefoxManifest.description !== chromeManifest.description) fail('description drift vs Chrome manifest');
if (JSON.stringify(firefoxManifest.icons) !== JSON.stringify(chromeManifest.icons)) fail('icons drift vs Chrome manifest');
if (JSON.stringify(firefoxManifest.permissions.slice().sort()) !==
    JSON.stringify(chromeManifest.permissions.slice().sort())) fail('permissions drift vs Chrome manifest');
if (firefoxManifest.action.default_popup !== chromeManifest.action.default_popup) fail('popup drift vs Chrome manifest');
if (firefoxManifest.action.default_title !== chromeManifest.action.default_title) fail('popup title drift vs Chrome manifest');
if (firefoxManifest.optional_permissions || firefoxManifest.permissions.includes('debugger')) {
  fail('Firefox target must not request debugger');
}
if (!firefoxManifest.browser_specific_settings || !firefoxManifest.browser_specific_settings.gecko) {
  fail('Firefox target must declare browser_specific_settings.gecko');
}
if (firefoxManifest.browser_specific_settings.gecko.id !== 'component-extractor@xlron01') {
  fail('unexpected Gecko ID');
}
if (firefoxManifest.background.service_worker) fail('Firefox target must use background.scripts, not service_worker');
if (!Array.isArray(firefoxManifest.background.scripts) || !firefoxManifest.background.scripts.includes('background.js')) {
  fail('Firefox background.scripts must include background.js');
}
// Adapter must load before anything that uses it (background.js imports it first).
if (firefoxManifest.background.scripts[0] !== 'platform/adapter.js') {
  fail('platform/adapter.js must be the first Firefox background script');
}
// CDP observability is Chrome-only: it must NOT ship in the Firefox package,
// and background.js loads it defensively so the shared script works on both.
if (firefoxManifest.background.scripts.includes('background/observability.js')) {
  fail('Chrome-only background/observability.js must not be in the Firefox manifest');
}

// ── 2. runtime allowlist (mirrors docs/BUILD.md shipping policy) ─────────────
const ALLOW_SUFFIXES = ['.js', '.css'];
function isShipped(path) {
  const p = path.split(sep).join('/');
  if (p === MANIFEST_NAME) return true;
  if (p.startsWith('background/') && ALLOW_SUFFIXES.includes(p.slice(p.lastIndexOf('.')))) {
    if (p === 'background/observability.js') return false;  // Chrome-only CDP module
    return true;
  }
  if (p === 'background.js') return true;
  if (p.startsWith('content/')) {
    if (!ALLOW_SUFFIXES.includes(p.slice(p.lastIndexOf('.')))) return false;
    if (p.endsWith('.html')) return false;              // dev fixtures
    return true;
  }
  if ((p.startsWith('popup/') || p.startsWith('workspace/')) &&
      ALLOW_SUFFIXES.includes(p.slice(p.lastIndexOf('.'))) || /^(popup|workspace)\/index\.html$/.test(p)) return true;
  if (p.startsWith('platform/') && ALLOW_SUFFIXES.includes(p.slice(p.lastIndexOf('.')))) return true;
  if (/^assets\/icon\d+\.png$/.test(p)) return true;
  return false;
}
const EXCLUDE_DIRS = new Set(['node_modules', '.git', 'dist', 'tests', 'research', 'docs', 'scripts', 'build']);

function collect(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (EXCLUDE_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...collect(full, base));
    else if (isShipped(relative(base, full))) out.push(relative(base, full));
  }
  return out;
}

// ── 3. source commit (never written into a Chrome artifact) ──────────────────
let commit = 'unknown';
try { commit = execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(); } catch (_) {}

// ── 4. copy ──────────────────────────────────────────────────────────────────
rmSync(DIST_FIREFOX, { recursive: true, force: true });
mkdirSync(DIST_FIREFOX, { recursive: true });

writeFileSync(join(DIST_FIREFOX, MANIFEST_NAME), JSON.stringify(firefoxManifest, null, 2) + '\n');

const relativePaths = collect(ROOT).filter(p => p !== MANIFEST_NAME).sort();
for (const rel of relativePaths) {
  const dest = join(DIST_FIREFOX, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(join(ROOT, rel), dest);
}

// ── 5. verify every manifest reference exists ────────────────────────────────
const refs = new Set();
for (const size of Object.values(firefoxManifest.icons || {})) refs.add(size);
refs.add(firefoxManifest.action.default_popup);
for (const f of firefoxManifest.background.scripts) refs.add(f);
for (const cs of firefoxManifest.content_scripts || []) for (const f of cs.js || []) refs.add(f);
for (const ref of refs) {
  if (!existsSync(join(DIST_FIREFOX, ref))) fail('manifest reference missing from dist: ' + ref);
}
// Chrome-only module must be absent from the Firefox package entirely.
if (existsSync(join(DIST_FIREFOX, 'background/observability.js'))) {
  fail('background/observability.js must not ship in the Firefox package');
}

writeFileSync(join(DIST_FIREFOX, 'BUILD-INFO.txt'),
  'component: Component Extractor\n' +
  'target: firefox-desktop\n' +
  'version: ' + version + '\n' +
  'source_commit: ' + commit + '\n' +
  'gecko_id: ' + firefoxManifest.browser_specific_settings.gecko.id + '\n' +
  'strict_min_version: ' + firefoxManifest.browser_specific_settings.gecko.strict_min_version + '\n' +
  'built_with: node ' + process.version + ' (deterministic store-zip)\n');

// ── 6. deterministic zip + sha256 ───────────────────────────────────────────
const zipEntries = [];
function walkZip(dir, base = dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkZip(full, base);
    else zipEntries.push({ path: relative(base, full).split(sep).join('/'), data: readFileSync(full) });
  }
}
walkZip(DIST_FIREFOX);
zipEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
const zip = zipStore(zipEntries);
const zipName = 'component-extractor-firefox-' + version + '.zip';
writeFileSync(join(DIST, zipName), zip);
const sha = sha256Hex(zip);
writeFileSync(join(DIST, zipName + '.sha256'), sha + '  ' + zipName + '\n');

console.log('Firefox build OK');
console.log('  dist dir : ' + relative(ROOT, DIST_FIREFOX));
console.log('  files    : ' + zipEntries.length);
console.log('  zip      : ' + relative(ROOT, join(DIST, zipName)) + ' (' + zip.length + ' bytes)');
console.log('  sha256   : ' + sha);
console.log('  commit   : ' + commit);