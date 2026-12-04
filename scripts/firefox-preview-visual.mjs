// Visual evidence: extract a real reactbits element, open the preview the way a
// user would (the workspace preview / export), screenshot it, and analyse the
// pixels — separating "the extraction is empty" from "the extraction renders
// blank in the preview".
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'visual-profile');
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
console.log('inspector active:', active);
const box = await evaluate(bidi, site.context, `
  (function () {
    var c = document.querySelector('canvas') || document.querySelector('main h1') || document.querySelector('main > div');
    if (!c) return null;
    var r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), tag: c.tagName };
  })()`);
console.log('target:', JSON.stringify(box));
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
// wait for a completed job
let job = null;
for (let i = 0; i < 60 && !job; i++) {
  await sleep(2000);
  try {
    job = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          var js = r && r.jobs || [];
          var done = js.filter(function (j) { return /Completed|Partial|Failed/.test(j.status); });
          resolve(done.length ? { id: done[done.length - 1].operationId, status: done[done.length - 1].status } : null);
        });
      })`);
  } catch (_) {}
}
console.log('job:', JSON.stringify(job));
if (!job) { await killFirefox(bidi); process.exit(1); }

const detail = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(job.id)} }, function (r) {
      var j = r && r.job || {};
      var html = typeof j.result === 'string' ? j.result : (j.result && j.result.html) || '';
      resolve({ htmlLength: html.length, hasDataUrl: html.indexOf('data:image') !== -1, imgs: (html.match(/<img/g) || []).length });
    });
  })`);
console.log('result:', JSON.stringify(detail));

// open the workspace on this job and screenshot the preview area
const ws = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(job.id)}`, wait: 'complete' });
await sleep(4500);
const panelState = await evaluate(bidi, ws.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    return f ? { srcdoc: f.srcdoc.length, w: f.offsetWidth, h: f.offsetHeight } : null;
  })()`);
console.log('workspace preview:', JSON.stringify(panelState));
const shot = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
mkdirSync(EVIDENCE, { recursive: true });
writeFileSync(join(EVIDENCE, 'workspace-preview.png'), Buffer.from(shot.data, 'base64'));
console.log('screenshot: research/firefox-e2e/workspace-preview.png');

// also open the extracted HTML itself (the "Open preview" button path) and screenshot it
const opened = await evaluate(bidi, ws.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    if (!f || !f.srcdoc) return null;
    window.open(f.srcdoc, '_blank', 'noopener');
    return true;
  })()`);
console.log('opened extracted html in a tab:', opened);
await sleep(4000);
const contexts = await (async () => {
  const tree = await bidi.send('browsingContext.getTree', {});
  const out = [];
  (function walk(nodes) { for (const n of nodes) { out.push({ context: n.context, url: n.url }); if (n.children) walk(n.children); } })(tree.contexts || []);
  return out;
})();
const blobTab = contexts.find(c => c.url.indexOf('blob:') === 0);
console.log('blob tab:', blobTab && blobTab.url.slice(0, 60));
if (blobTab) {
  await sleep(2500);
  const shot2 = await bidi.send('browsingContext.captureScreenshot', { context: blobTab.context });
  writeFileSync(join(EVIDENCE, 'extracted-component.png'), Buffer.from(shot2.data, 'base64'));
  console.log('screenshot: research/firefox-e2e/extracted-component.png');
  const inner = await evaluate(bidi, blobTab.context, `
    (function () {
      var d = document;
      return { children: d.body ? d.body.childElementCount : 0, h: d.body ? d.body.scrollHeight : 0,
               bg: d.defaultView.getComputedStyle(d.body).backgroundColor };
    })()`);
  console.log('extracted page state:', JSON.stringify(inner));
}
await killFirefox(bidi);
process.exit(0);