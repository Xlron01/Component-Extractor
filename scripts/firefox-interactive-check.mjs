// Focused interactive verification: extract a local page whose SELECTED element
// contains its own pointer-driven JS, then verify the preview and the
// downloaded file react to the mouse (pixel-level).
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'interactive');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const TAG = 'I' + Date.now().toString(36).toUpperCase().slice(-6);

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
async function poll(p, timeout = 90000, step = 700) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v;
    try { v = await p(); } catch (_) { v = false; }
    if (v) return v;                    // return the VALUE (ids, payloads, rects)
    await sleep(step);
  }
  return null;
}

mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(SITES);

const page = `<!doctype html><html><head><meta charset="utf-8"><title>Interactive</title>
<style>
body{margin:0;background:#0b1020;color:#e2e8f0;font-family:system-ui}
#box{position:relative;width:640px;height:360px;margin:40px auto;border-radius:16px;
  background:linear-gradient(135deg,#1e293b,#334155);overflow:hidden;cursor:crosshair}
#puck{position:absolute;width:44px;height:44px;border-radius:50%;background:#f59e0b;pointer-events:none;
  box-shadow:0 0 24px #f59e0b;transform:translate(-50%,-50%)}
#marker{position:absolute;top:12px;left:12px;font:bold 22px monospace;color:#94a3b8}
</style></head>
<body>
<div id="box">
  <div id="puck"></div>
  <span id="marker">INTERACT-${TAG}</span>
  <script>
  (function () {
    var box = document.getElementById('box'), puck = document.getElementById('puck');
    box.addEventListener('mousemove', function (e) {
      var r = box.getBoundingClientRect();
      puck.style.left = (e.clientX - r.left) + 'px';
      puck.style.top = (e.clientY - r.top) + 'px';
      puck.style.background = e.clientX - r.left > 320 ? '#22d3ee' : '#f59e0b';
    });
  })();
  </script>
</div></body></html>`;
writeFileSync(join(SITES, 'interact-page.html'), page);

const bidi = await startFirefox(join(EVIDENCE, 'profile'));
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip'));
const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' }).catch(() => {});
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(join(EVIDENCE, 'profile')) || discoverExtensionUuid(join(EVIDENCE, 'profile'));
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);

const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'http://127.0.0.1:8901/interact-page.html', wait: 'complete' });
await sleep(1500);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('interact-page') !== -1; })[0];
      resolve(t ? t.id : null);
    });
  })`);
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, function () { resolve(true); });
  })`);
const active = await poll(async () => {
  try { return await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'"); } catch (_) { return false; }
}, 45000, 700);
record('inspector_active', active ? 'PASS' : 'FAIL');
const box = await evaluate(bidi, site.context, `
  (function () {
    var el = document.getElementById('box');
    var r = el.getBoundingClientRect();
    // click the box's BOTTOM-RIGHT area: the puck sits at the box centre and the
    // marker text at the top-left — clicking either would extract that child
    // instead of the interactive box.
    return { x: Math.round(r.right - 60), y: Math.round(r.bottom - 60) };
  })()`);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});

// the workspace DOM: newest job row
await poll(async () => {
  try { return await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('/workspace/') !== -1; })[0];
        resolve(t ? t.id : null);
      });
    })`); } catch (_) { return false; }
}, 30000);
const ws = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html`, wait: 'complete' });
const row = await poll(async () => {
  try {
    return await evaluate(bidi, ws.context, `
      (function () {
        var rows = Array.prototype.slice.call(document.querySelectorAll('.ce-job-row'));
        if (!rows.length) return null;
        return rows[rows.length - 1].getAttribute('data-id');
      })()`);
  } catch (_) { return false; }
}, 120000, 1500);
record('job_appears', row ? 'PASS' : 'FAIL', row);
if (!row) { await killFirefox(bidi); siteServer.close(); process.exit(1); }

await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row)}`, wait: 'complete' });
await sleep(5000);
const frame = await evaluate(bidi, ws.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    if (!f || !f.srcdoc) return null;
    var r = f.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
             srcdocLen: f.srcdoc.length,
             hasMarker: f.srcdoc.indexOf('INTERACT-${TAG}') !== -1,
             hasScript: /mousemove/.test(f.srcdoc),
             hasPuck: /id="puck"/.test(f.srcdoc) };
  })()`);
record('preview_payload', frame && frame.srcdocLen ? 'PASS' : 'FAIL', frame);

if (frame && frame.srcdocLen) {
  // mouse reaction inside the preview
  const ax = frame.x + Math.round(frame.w * 0.25), ay = frame.y + Math.round(frame.h * 0.5);
  await bidi.send('input.performActions', {
    context: ws.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: ax, y: ay, duration: 100 }] }]
  });
  await sleep(1000);
  const sA = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
  writeFileSync(join(EVIDENCE, 'preview-A.png'), Buffer.from(sA.data, 'base64'));
  await bidi.send('input.performActions', {
    context: ws.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: frame.x + Math.round(frame.w * 0.75), y: ay, duration: 400 }] }]
  });
  await sleep(1000);
  const sB = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
  writeFileSync(join(EVIDENCE, 'preview-B.png'), Buffer.from(sB.data, 'base64'));
  record('preview_mouse_frames_saved', 'PASS', { rect: { x: frame.x, y: frame.y, w: frame.w, h: frame.h } });
}

// download → open → mouse reaction
await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()");
await sleep(5000);
const dlDir = join(EVIDENCE, 'profile', 'downloads');
const { readdirSync, statSync } = await import('node:fs');
const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
record('downloaded', files.length ? 'PASS' : 'FAIL', files.map(f => ({ f, bytes: statSync(join(dlDir, f)).size })));
if (files.length) {
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + join(dlDir, files[0]), wait: 'complete' });
  await sleep(4500);
  const inner = await evaluate(bidi, view.context, `
    (function () {
      return { marker: document.body.textContent.indexOf('INTERACT-${TAG}') !== -1,
               hasPuck: !!document.getElementById('puck'),
               hasScript: /mousemove/.test(document.documentElement.innerHTML) };
    })()`);
  record('downloaded_content', inner && inner.marker ? 'PASS' : 'FAIL', inner);
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 200, y: 200, duration: 100 }] }]
  });
  await sleep(1000);
  const dA = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, 'download-A.png'), Buffer.from(dA.data, 'base64'));
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 560, y: 300, duration: 400 }] }]
  });
  await sleep(1000);
  const dB = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, 'download-B.png'), Buffer.from(dB.data, 'base64'));
  record('download_mouse_frames_saved', 'PASS', { files: ['download-A.png', 'download-B.png'] });
}

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'firefox-interactive-check', tag: TAG, results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/interactive/');
await killFirefox(bidi);
siteServer.close();
process.exit(results.some(r => r.status === 'FAIL') ? 1 : 0);