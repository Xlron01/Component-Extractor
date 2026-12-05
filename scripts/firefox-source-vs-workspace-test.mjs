// BUGFIX-FIREFOX-CAPTURE-01 — deterministic source-vs-workspace isolation test.
// Reads the WORKSPACE'S OWN DOM (no runtime-message polling): the job list, the
// selected job's captured frame, and the preview payload — i.e. exactly the
// user-visible chain. Source Tab A is a red canvas with a unique marker; the
// Workspace tab (dark UI) is the ACTIVE tab when the capture happens.
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'source-vs-workspace');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const MARKER = 'SRC-' + Date.now().toString(36).toUpperCase();

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 280) : ''}`);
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

// ── Source Tab A: bright red canvas, white cross, unique marker ──────────────
const sourcePage = `<!doctype html><html><head><meta charset="utf-8"><title>Source A</title>
<style>body{margin:0;background:#111;display:grid;place-items:center;height:100vh}</style></head>
<body><canvas id="src-canvas" width="600" height="360"></canvas>
<script>
(function () {
  var c = document.getElementById('src-canvas'), x = c.getContext('2d');
  x.fillStyle = '#e11d48'; x.fillRect(0, 0, 600, 360);
  x.strokeStyle = '#ffffff'; x.lineWidth = 14;
  x.beginPath(); x.moveTo(0, 180); x.lineTo(600, 180); x.stroke();
  x.beginPath(); x.moveTo(300, 0); x.lineTo(300, 360); x.stroke();
  x.fillStyle = '#ffffff'; x.font = 'bold 44px monospace';
  x.fillText('${MARKER}', 40, 320);
})();
</script></body></html>`;
writeFileSync(join(SITES, 'source-a.html'), sourcePage);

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

// 1. open Source Tab A and start the real selection
const src = await bidi.send('browsingContext.create', { type: 'tab' });
const srcCtx = src.context;
await bidi.send('browsingContext.navigate', { context: srcCtx, url: 'http://127.0.0.1:8901/source-a.html', wait: 'complete' });
await sleep(1200);
const srcTabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('source-a') !== -1; })[0];
      resolve(t ? t.id : null);
    });
  })`);
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(srcTabId)} }, function () { resolve(true); });
  })`);
const active = await poll(async () => {
  try { return await evaluate(bidi, srcCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) { return false; }
}, 45000, 700);
record('source_tab_inspector_active', active ? 'PASS' : 'FAIL');
const box = await evaluate(bidi, srcCtx, `
  (function () {
    var c = document.getElementById('src-canvas');
    var r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
await bidi.send('input.performActions', {
  context: srcCtx,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
// 2. the Workspace opens (real flow) and becomes the ACTIVE tab — the capture
//    happens while it is active: the exact reported failure mode.
const activeTab = await poll(async () => {
  try {
    return await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({ active: true, currentWindow: true }, function (t) {
          resolve(t && t[0] && String(t[0].url).indexOf('/workspace/') !== -1 ? t[0].url : null);
        });
      })`);
  } catch (_) { return false; }
}, 20000);
record('workspace_is_the_active_tab_at_capture_time', activeTab ? 'PASS (the hard case is exercised)' : 'FAIL');

// 3. read the WORKSPACE'S OWN DOM: the job that appeared (no message polling)
const wsTab = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('/workspace/') !== -1; })[0];
      resolve(t ? t.id : null);
    });
  })`);
const wsPage = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: wsPage.context, url: `moz-extension://${uuid}/workspace/index.html`, wait: 'complete' });
await poll(() => evaluate(bidi, wsPage.context, "document.readyState === 'complete'"), 20000);

const jobRow = await poll(async () => {
  try {
    return await evaluate(bidi, wsPage.context, `
      (function () {
        var rows = Array.prototype.slice.call(document.querySelectorAll('.ce-job-row'));
        if (!rows.length) return null;
        var row = rows[rows.length - 1];
        return { id: row.getAttribute('data-id'),
                 text: (row.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120) };
      })()`);
  } catch (_) { return false; }
}, 90000, 1500);
record('workspace_shows_the_new_job', jobRow ? 'PASS' : 'FAIL', jobRow);
if (!jobRow) {
  writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'firefox-source-vs-workspace', marker: MARKER, results, finished: new Date().toISOString() }, null, 2));
  await killFirefox(bidi); siteServer.close(); process.exit(1);
}

// 4. open the job (by hash navigation — the path proven to load the detail view)
await bidi.send('browsingContext.navigate', { context: wsPage.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(jobRow.id)}`, wait: 'complete' });
await sleep(3000);
const frame = await poll(async () => {
  try {
    return await evaluate(bidi, wsPage.context, `
      (function () {
        var cf = document.getElementById('capturedFrames');
        var img = cf && !cf.hidden ? cf.querySelector('img') : null;
        var f = document.getElementById('previewFrame');
        if (!img) return null;
        return { src: img.getAttribute('src'),
                 natural: { w: img.naturalWidth, h: img.naturalHeight },
                 caption: (cf.querySelector('figcaption') || {}).textContent,
                 srcdocLen: f ? f.srcdoc.length : 0,
                 heading: (document.getElementById('detailHeading') || {}).textContent };
      })()`);
  } catch (_) { return false; }
}, 60000, 1500);
record('workspace_preview_has_captured_frame', frame && frame.src ? 'PASS' : 'FAIL', frame && { natural: frame.natural, caption: frame.caption, srcdocLen: frame.srcdocLen, heading: frame.heading });

if (frame && frame.src) {
  writeFileSync(join(EVIDENCE, 'workspace-captured-frame.png'), Buffer.from(frame.src.split(',')[1], 'base64'));
  record('captured_frame_saved', 'PASS', { file: 'workspace-captured-frame.png', bytes: frame.src.length * 3 / 4 });
}
// 4b. dump the extracted HTML for analysis
const srcdoc = await evaluate(bidi, wsPage.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    return f && f.srcdoc ? f.srcdoc : null;
  })()`);
if (srcdoc) {
  writeFileSync(join(EVIDENCE, 'extracted-html.html'), srcdoc);
  record('extracted_html_saved', 'PASS', { file: 'extracted-html.html', bytes: srcdoc.length,
    hasDataImage: srcdoc.indexOf('data:image/png') !== -1,
    canvasFreeze: srcdoc.indexOf('data-suid-canvas-freeze') !== -1,
    hasCanvasTag: /<canvas/i.test(srcdoc) });
}
// 5. the downloaded artifact through the real button
await evaluate(bidi, wsPage.context, "document.getElementById('previewOpenBtn').click()");
await sleep(5000);
const dlDir = join(EVIDENCE, 'profile', 'downloads');
const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
record('downloaded_artifact', files.length ? 'PASS' : 'FAIL', files.map(f => ({ f, bytes: statSync(join(dlDir, f)).size })));
if (files.length) {
  const html = (await import('node:fs')).readFileSync(join(dlDir, files[0]), 'utf8');
  const m = /src="data:image\/png;base64,([^"]+)"/.exec(html);
  if (m) writeFileSync(join(EVIDENCE, 'downloaded-frame.png'), Buffer.from(m[1], 'base64'));
  record('downloaded_frame_saved', m ? 'PASS' : 'FAIL', { file: 'downloaded-frame.png', markerInHtml: html.indexOf(MARKER) !== -1 });
}

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'firefox-source-vs-workspace', marker: MARKER, results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/source-vs-workspace/  (marker ' + MARKER + ')');
await killFirefox(bidi);
siteServer.close();
const bad = results.filter(r => r.status !== 'PASS').length;
console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS / ${bad} FAIL`);
process.exit(bad ? 1 : 0);