// Read the Horizon Bloom job's stored artifact, save it, open it independently
// and verify: the canvas visual, the paywall state, the extraction completeness.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/horizon-extract');
mkdirSync(EVIDENCE, { recursive: true });
// reuse the extraction run's profile: the job lives in its storage (BiDi prefs appended manually — prepareProfile would wipe it)
startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(EVIDENCE) || discoverExtensionUuid(EVIDENCE);
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);
// the Horizon Bloom job from the previous extraction run
const jobId = 'op-28630b3d-3144-4149-9aac-4566f37792da';
const jobRaw = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (j) {
      resolve(JSON.stringify(j ? { status: j.status, error: j.error, componentName: j.componentName,
        htmlLen: j.result && j.result.html ? j.result.html.length : 0,
        mode: j.result && j.result.mode, recovery: j.result && j.result.actualRecoveryMode } : null));
    });
  })`);
console.log('JOB:', jobRaw);
const job = JSON.parse(jobRaw);
if (!job || !job.htmlLen) { console.log('no artifact stored'); process.exit(1); }

// pull the full html
const html = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (j) {
      resolve(j.result.html);
    });
  })`);
const file = join(EVIDENCE, 'artifact.html');
writeFileSync(file, html);
console.log('artifact saved:', html.length, 'bytes');
console.log('structure:', JSON.stringify({
  canvases: (html.match(/<canvas/g) || []).length,
  replayCanvas: html.indexOf('data-suid-generic-replay') !== -1 ? 'yes' : 'no',
  frozenImg: (html.match(/data-suid-canvas-freeze|data-suid-static-fallback/g) || []).length,
  dataUris: (html.match(/data:image\/[a-z+]+;base64,/g) || []).length,
  paywallInArtifact: /rbp-sc|unlock/i.test(html),
  scripts: (html.match(/<script/g) || []).length
}));

// independent execution
const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + file, wait: 'complete' });
await sleep(6000);
const st = await evaluate(bidi, view.context, `
  (function () {
    var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
    var img = document.querySelector('img[data-suid-canvas-freeze], img[data-suid-static-fallback]') || document.querySelector('img');
    return { canvases: document.querySelectorAll('canvas').length,
             replay: !!document.querySelector('canvas[data-suid-generic-replay]'),
             frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null,
             imgSrc: img ? (img.src || '').slice(0, 30) : null,
             imgVisible: img ? (getComputedStyle(img).display + '/' + getComputedStyle(img).visibility) : null,
             paywallButtons: document.querySelectorAll('.rbp-sc-button').length };
  })()`).catch(e => String(e).slice(0, 140));
console.log('INDEPENDENT EXECUTION:', JSON.stringify(st));

// visual: screenshot of the artifact's canvas area
const box = await evaluate(bidi, view.context, `
  (function () {
    var el = document.body.firstElementChild;
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  })()`).catch(() => null);
if (box && box.w > 10) {
  const shot = await bidi.send('browsingContext.captureScreenshot', { context: view.context,
    clip: { type: 'box', x: box.x, y: box.y, width: Math.min(box.w, 1280), height: Math.min(box.h, 886) } });
  writeFileSync(join(EVIDENCE, 'artifact-visual.png'), Buffer.from(shot.data, 'base64'));
  const png = decodePng(readFileSync(join(EVIDENCE, 'artifact-visual.png')));
  const d = png.data; let sat = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 7) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    sat += Math.max(r, g, b) - Math.min(r, g, b); n++;
  }
  console.log('artifact visual:', png.width + 'x' + png.height, 'avgSat=' + Math.round(sat / n));
}
await killFirefox(bidi);
process.exit(0);
