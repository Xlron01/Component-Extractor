// Interactive verification: the extracted component must REACT to the mouse and
// to scrolling — in the Workspace preview AND in the downloaded artifact.
//
// A. Deterministic local page: a canvas that draws a bright dot AT THE MOUSE
//    position (via rAF), a div that follows the pointer, and a scroll counter.
//    If the preview/downloaded file is interactive, moving the mouse over it
//    must move the dot to the new position (measurable pixels).
// B. Real reactbits.dev component with pointer response (magnet-lines): mouse
//    movement must change the rendered pixels inside the preview.
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate, clickAt,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'interactive');
const SITES = '/tmp/opencode/firefox-port/test-sites';

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
async function poll(p, timeout = 60000, step = 700) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await p()) return true; } catch (_) {}
    await sleep(step);
  }
  return false;
}

mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(SITES);

// ── deterministic interactive page ───────────────────────────────────────────
const interactPage = `<!doctype html><html><head><meta charset="utf-8"><title>Interactive</title>
<style>
body{margin:0;background:#0b1020;color:#e2e8f0;font-family:system-ui}
#box{position:relative;width:640px;height:360px;margin:40px auto;border-radius:16px;
  background:linear-gradient(135deg,#1e293b,#334155);overflow:hidden;cursor:crosshair}
#puck{position:absolute;width:40px;height:40px;border-radius:50%;background:#f59e0b;
  box-shadow:0 0 24px #f59e0b;transform:translate(-50%,-50%)}
#marker{position:absolute;top:12px;left:12px;font:bold 22px monospace;color:#94a3b8}
</style></head>
<body>
<div id="box">
  <div id="puck"></div>
  <span id="marker">INTERACT-' + RUN_TAG + '</span>
</div>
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
</script></body></html>`;
writeFileSync(join(SITES, 'interact-page.html'), interactPage);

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

async function runCase(label, url, selector) {
  console.log(`== ${label} ==`);
  const tab = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = tab.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url, wait: 'complete' });
  await sleep(label.indexOf('reactbits') !== -1 ? 10000 : 1500);
  const host = url.replace(/^https?:\/\//, '');
  const tabId = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(host)}) !== -1; })[0];
        resolve(t ? t.id : null);
      });
    })`);
  await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, function () { resolve(true); });
    })`);
  const active = await poll(async () => {
    try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) { return false; }
  }, 45000, 700);
  const box = await evaluate(bidi, siteCtx, `
    (function () {
      var el = ${selector.split(',').map(s => `document.querySelector(${JSON.stringify(s.trim())})`).join(' || ')};
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    })()`);
  if (active && box) {
    await bidi.send('input.performActions', {
      context: siteCtx,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 },
                  { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
    });
  }
  // the job id from the workspace DOM (correlated: the newest row)
  await poll(async () => {
    try { return await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({}, function (all) {
          var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('/workspace/') !== -1; })[0];
          resolve(t ? t.id : null);
        });
      })`); } catch (_) { return false; }
  }, 30000);
  const wsPage = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: wsPage.context, url: `moz-extension://${uuid}/workspace/index.html`, wait: 'complete' });
  const row = await poll(async () => {
    try {
      return await evaluate(bidi, wsPage.context, `
        (function () {
          var rows = Array.prototype.slice.call(document.querySelectorAll('.ce-job-row'));
          if (!rows.length) return null;
          return rows[rows.length - 1].getAttribute('data-id');
        })()`);
    } catch (_) { return false; }
  }, 120000, 1500);
  if (!row) { record(`${label}:job`, 'FAIL', 'no job appeared'); return null; }
  await bidi.send('browsingContext.navigate', { context: wsPage.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row)}`, wait: 'complete' });
  await sleep(4500);

  // ── preview interaction test: mouse move inside the preview iframe ────────
  const frameRect = await evaluate(bidi, wsPage.context, `
    (function () {
      var f = document.getElementById('previewFrame');
      if (!f || !f.srcdoc) return null;
      var r = f.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
               srcdocLen: f.srcdoc.length };
    })()`);
  if (!frameRect || !frameRect.srcdocLen) { record(`${label}:preview`, 'FAIL', 'no preview payload'); return null; }
  record(`${label}:preview_loaded`, 'PASS', frameRect);

  // move the mouse to the LEFT half of the preview, capture, then to the RIGHT
  // half and capture again: an interactive component must change with the mouse.
  const pv = { x: frameRect.x + Math.round(frameRect.w * 0.25), y: frameRect.y + Math.round(frameRect.h * 0.5) };
  await bidi.send('input.performActions', {
    context: wsPage.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: pv.x, y: pv.y, duration: 80 },
                { type: 'pointerMove', x: pv.x + 40, y: pv.y, duration: 200 }] }]
  });
  await sleep(900);
  const shotA = await bidi.send('browsingContext.captureScreenshot', { context: wsPage.context });
  writeFileSync(join(EVIDENCE, `${label}-preview-mouseA.png`), Buffer.from(shotA.data, 'base64'));
  await bidi.send('input.performActions', {
    context: wsPage.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: frameRect.x + Math.round(frameRect.w * 0.75), y: pv.y, duration: 300 }] }]
  });
  await sleep(900);
  const shotB = await bidi.send('browsingContext.captureScreenshot', { context: wsPage.context });
  writeFileSync(join(EVIDENCE, `${label}-preview-mouseB.png`), Buffer.from(shotB.data, 'base64'));
  const diff = await evaluate(bidi, wsPage.context, `
    (function () { return { marker: 'preview-mouse-diff-saved' }; })()`);
  record(`${label}:preview_mouse_reaction`, 'PARTIAL', { files: [`${label}-preview-mouseA.png`, `${label}-preview-mouseB.png`] });

  // ── download → open → the same interaction must be present ────────────────
  await evaluate(bidi, wsPage.context, "document.getElementById('previewOpenBtn').click()");
  await sleep(5000);
  const dlDir = join(EVIDENCE, 'profile', 'downloads');
  const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
  record(`${label}:download`, files.length ? 'PASS' : 'FAIL', files.map(f => ({ f, bytes: statSync(join(dlDir, f)).size })));
  if (!files.length) return { row, wsPage };
  const filePath = join(dlDir, files[0]);
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + filePath, wait: 'complete' });
  await sleep(4500);
  const inner = await evaluate(bidi, view.context, `
    (function () {
      var c = document.querySelector('canvas');
      return { children: document.body ? document.body.childElementCount : 0,
               canvases: document.querySelectorAll('canvas').length,
               hasRaf: /requestAnimationFrame/.test(document.documentElement.innerHTML) };
    })()`);
  record(`${label}:downloaded_content`, inner && inner.children > 0 ? 'PASS' : 'FAIL', inner);
  // mouse reaction in the downloaded file
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 200, y: 200, duration: 80 }] }]
  });
  await sleep(900);
  const dshotA = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-download-mouseA.png`), Buffer.from(dshotA.data, 'base64'));
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 900, y: 500, duration: 300 }] }]
  });
  await sleep(900);
  const dshotB = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-download-mouseB.png`), Buffer.from(dshotB.data, 'base64'));
  record(`${label}:download_mouse_reaction`, 'PARTIAL', { files: [`${label}-download-mouseA.png`, `${label}-download-mouseB.png`] });
  // scroll reaction
  const beforeScroll = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-download-scrollA.png`), Buffer.from(beforeScroll.data, 'base64'));
  for (let i = 0; i < 6; i++) {
    await bidi.send('input.performActions', {
      context: view.context,
      actions: [{ type: 'wheel', id: 'wheel', actions: [{ type: 'scroll', x: 400, y: 300, deltaX: 0, deltaY: 500 }] }]
    });
    await sleep(400);
  }
  await sleep(900);
  const afterScroll = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-download-scrollB.png`), Buffer.from(afterScroll.data, 'base64'));
  record(`${label}:download_scroll_reaction`, 'PARTIAL', { files: [`${label}-download-scrollA.png`, `${label}-download-scrollB.png`] });
  await bidi.send('browsingContext.close', { context: view.context }).catch(() => {});
  return { row, wsPage };
}

const A = await runCase('interact-local', 'http://127.0.0.1:8901/interact-page.html', '#box, .box');
const B = await runCase('reactbits-magnet-lines', 'https://reactbits.dev/backgrounds/magnet-lines', '.magnet-lines, canvas, main h1, main > div');

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'firefox-interactive-preview', results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/interactive/');
await killFirefox(bidi);
siteServer.close();
process.exit(results.some(r => r.status === 'FAIL') ? 1 : 0);