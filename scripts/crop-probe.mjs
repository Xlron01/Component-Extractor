// Crop-level analysis: screenshot the workspace with the preview open, crop the
// preview frame region, and analyse those pixels — plus render the extracted
// HTML in a same-origin frame to confirm the embedded image loads.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'crop-profile');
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
await sleep(5000);
// the frame's rect on the workspace page
const rect = await evaluate(bidi, ws.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    if (!f) return null;
    var r = f.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), srcdoc: f.srcdoc.length };
  })()`);
console.log('preview rect:', JSON.stringify(rect));
const shot = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
writeFileSync(join(EVIDENCE, 'workspace-full.png'), Buffer.from(shot.data, 'base64'));
// crop metadata for offline analysis
writeFileSync(join(EVIDENCE, 'preview-rect.json'), JSON.stringify(rect));
console.log('saved workspace-full.png + preview-rect.json');

// render the extracted HTML in a SAME-ORIGIN frame (no sandbox) so we can read it
const render = await evaluate(bidi, ws.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(job.id)} }, function (r) {
      var html = typeof r.job.result === 'string' ? r.job.result : (r.job.result && r.job.result.html) || '';
      var f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:600px;border:0;z-index:9999;background:#fff';
      document.body.appendChild(f);
      f.srcdoc = html;
      setTimeout(function () {
        var d = f.contentDocument;
        var img = d.querySelector('img');
        var out = {
          bodyChildren: d.body ? d.body.childElementCount : 0,
          bodyBg: d.defaultView.getComputedStyle(d.body).backgroundColor,
          firstRect: (function () { var e = d.body.firstElementChild; if (!e) return null; var rr = e.getBoundingClientRect(); return { w: rr.width, h: rr.height, bg: d.defaultView.getComputedStyle(e).backgroundColor }; })(),
          imgNatural: img ? { w: img.naturalWidth, h: img.naturalHeight, src: String(img.src).slice(0, 30) } : null,
          canvases: d.querySelectorAll('canvas').length
        };
        f.remove();
        resolve(out);
      }, 4000);
    });
  })`);
console.log('extracted render state:', JSON.stringify(render));
await killFirefox(bidi);
process.exit(0);