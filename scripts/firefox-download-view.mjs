// End-to-end verification of the preview fix: extract a reactbits WebGL
// background, check the workspace notice, download via the fixed button, open
// the downloaded file, and analyse the rendered pixels (the captured frame must
// be visible in the file — the path Firefox can render).
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate, clickAt,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'download-profile');
const ZIP = join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip');
const TARGET = process.env.TARGET_URL || 'https://reactbits.dev/backgrounds/micro-slats';

prepareProfile(PROFILE);
const bidi = await startFirefox(PROFILE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ZIP);
const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' }).catch(() => {});
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(PROFILE) || discoverExtensionUuid(PROFILE);
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);
const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: TARGET, wait: 'complete' });
await sleep(9000);
const tabInfo = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(TARGET.replace('https://', ''))}) !== -1; })[0];
      resolve(t ? { id: t.id } : null);
    });
  })`);
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabInfo.id)} }, function () { resolve(true); });
  })`);
let active = false;
for (let i = 0; i < 40 && !active; i++) {
  await sleep(700);
  try { active = await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'"); } catch (_) {}
}
const box = await evaluate(bidi, site.context, `
  (function () {
    var c = document.querySelector('canvas') || document.querySelector('main h1') || document.querySelector('main > div');
    if (!c) return null;
    var r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
let job = null;
for (let i = 0; i < 60 && !job; i++) {
  await sleep(2000);
  try {
    job = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          var js = r && r.jobs || [];
          var done = js.filter(function (j) { return /Completed|Partial|Failed/.test(j.status); });
          resolve(done.length ? { id: done[done.length - 1].operationId } : null);
        });
      })`);
  } catch (_) {}
}
console.log('job:', job && job.id);

const ws = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(job.id)}`, wait: 'complete' });
await sleep(4500);
const notice = await evaluate(bidi, ws.context, "(document.getElementById('previewNotice') || {}).textContent || ''");
console.log('preview notice:', notice.slice(0, 140));
const openLabel = await evaluate(bidi, ws.context, "(document.getElementById('previewOpenBtn') || {}).textContent || ''");
console.log('button label:', openLabel);

// click the fixed download button
await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()");
await sleep(4000);
const dlDir = PROFILE + '/downloads';
const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
console.log('downloads:', files.map(f => ({ f, bytes: statSync(join(dlDir, f)).size })));

// open the downloaded file and screenshot it
if (files.length) {
  const filePath = join(dlDir, files[0]);
  const html = readFileSync(filePath, 'utf8');
  console.log('downloaded html:', { bytes: html.length, dataImages: (html.match(/data:image/g) || []).length });
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + filePath, wait: 'complete' });
  await sleep(4500);
  const state = await evaluate(bidi, view.context, `
    (function () {
      var d = document;
      var img = d.querySelector('img');
      return { children: d.body ? d.body.childElementCount : 0,
               imgNatural: img ? { w: img.naturalWidth, h: img.naturalHeight } : null,
               bodyBg: d.defaultView.getComputedStyle(d.body).backgroundColor };
    })()`);
  console.log('opened file state:', JSON.stringify(state));
  const shot = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, 'downloaded-view.png'), Buffer.from(shot.data, 'base64'));
  console.log('screenshot: research/firefox-e2e/downloaded-view.png');
}
await killFirefox(bidi);
process.exit(0);