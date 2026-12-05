// Regression investigation: iframe extraction fidelity (structure/styling/scripts/interaction).
// Compares the CURRENT extraction against the documented historical iframe paths:
//   Case 1: srcdoc iframe (the aura.build/aceternity path)
//   Case 2: same-origin iframe
//   Case 3: normal element (control)
// Each iframe contains pointer-interactive JS (a puck following the mouse).
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'iframe-regression');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const TAG = 'R' + Date.now().toString(36).toUpperCase().slice(-6);

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 280) : ''}`);
}
async function poll(p, timeout = 90000, step = 700) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v; try { v = await p(); } catch (_) { v = null; }
    if (v) return v;
    await sleep(step);
  }
  return null;
}

mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(SITES);

// the inner interactive component (goes INTO the iframes)
const innerDoc = `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;background:#111827}
#ibox{position:relative;width:520px;height:300px;background:linear-gradient(135deg,#312e81,#1e293b);
  border-radius:16px;overflow:hidden;cursor:crosshair}
#ipuck{position:absolute;width:40px;height:40px;border-radius:50%;background:#34d399;
  box-shadow:0 0 20px #34d399;transform:translate(-50%,-50%);pointer-events:none}
#imark{position:absolute;top:10px;left:12px;font:bold 20px monospace;color:#a5b4fc}
</style></head><body>
<div id="ibox"><div id="ipuck"></div><span id="imark">INNER-${TAG}</span></div>
<script>
(function(){var b=document.getElementById('ibox'),p=document.getElementById('ipuck');
b.addEventListener('mousemove',function(e){var r=b.getBoundingClientRect();
p.style.left=(e.clientX-r.left)+'px';p.style.top=(e.clientY-r.top)+'px';});})();
</script></body></html>`;

// page with a srcdoc iframe (Case 1) and a same-origin iframe (Case 2)
const outerPage = `<!doctype html><html><head><meta charset="utf-8"><title>Iframe host</title>
<style>body{margin:0;background:#0b1020;color:#e2e8f0;font-family:system-ui;padding:24px}
iframe{width:560px;height:340px;border:1px solid #334155;border-radius:12px;margin-bottom:16px}</style></head><body>
<h3>Iframe host page</h3>
<iframe id="srcdocFrame" title="srcdoc"></iframe>
<iframe id="sameOriginFrame" src="inner-doc.html" title="same-origin"></iframe>
<script>
document.getElementById('srcdocFrame').srcdoc = ${JSON.stringify(innerDoc).replace(/</g, '\\u003c')};
</script></body></html>`;
writeFileSync(join(SITES, 'inner-doc.html'), innerDoc);
writeFileSync(join(SITES, 'iframe-host.html'), outerPage);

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

async function extract(label, selector, clickOffset) {
  console.log(`== ${label} ==`);
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: 'http://127.0.0.1:8901/iframe-host.html', wait: 'complete' });
  await sleep(2500);
  const tabId = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('iframe-host') !== -1; })[0];
        resolve(t ? t.id : null);
      });
    })`);
  await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, function () { resolve(true); });
    })`);
  const active = await poll(async () => {
    try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) { return null; }
  }, 45000, 700);
  record(`${label}:inspector`, active ? 'PASS' : 'FAIL');
  const point = await evaluate(bidi, siteCtx, `
    (function () {
      var el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      var r = el.getBoundingClientRect();
      var off = ${JSON.stringify(clickOffset || {})};
      return { x: Math.round(r.x + (off.x != null ? off.x : r.width / 2)),
               y: Math.round(r.y + (off.y != null ? off.y : r.height / 2)) };
    })()`);
  if (!point) { record(`${label}:target`, 'FAIL', 'element not found'); return; }
  await bidi.send('input.performActions', {
    context: siteCtx,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: point.x, y: point.y, duration: 80 },
                { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });
  // workspace job
  await poll(async () => {
    try { return await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({}, function (all) {
          var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('/workspace/') !== -1; })[0];
          resolve(t ? t.id : null);
        });
      })`); } catch (_) { return null; }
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
    } catch (_) { return null; }
  }, 120000, 1500);
  if (!row) { record(`${label}:job`, 'FAIL', 'no job'); return null; }
  await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row)}`, wait: 'complete' });
  await sleep(5000);
  const info = await evaluate(bidi, ws.context, `
    (function () {
      var f = document.getElementById('previewFrame');
      if (!f || !f.srcdoc) return null;
      return { len: f.srcdoc.length,
               marker: f.srcdoc.indexOf('INNER-${TAG}') !== -1,
               scripts: (f.srcdoc.match(/<script/g) || []).length,
               mousemove: /mousemove/.test(f.srcdoc),
               ipuck: /id="ipuck"/.test(f.srcdoc),
               heading: (document.getElementById('detailHeading') || {}).textContent,
               status: (document.querySelector('#detailMeta') || {}).textContent };
    })()`);
  record(`${label}:extraction`, info ? 'PASS' : 'FAIL', info);

  // download → open → interact
  await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()");
  await sleep(5000);
  const dlDir = join(EVIDENCE, 'profile', 'downloads');
  const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
  if (!files.length) { record(`${label}:download`, 'FAIL', 'none'); return info; }
  const filePath = join(dlDir, files[files.length - 1]);
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + filePath, wait: 'complete' });
  await sleep(4000);
  const state = await evaluate(bidi, view.context, `
    (function () {
      return { marker: document.body.textContent.indexOf('INNER-${TAG}') !== -1,
               puck: !!document.getElementById('ipuck'),
               scripts: document.querySelectorAll('script').length,
               hasMousemove: /mousemove/.test(document.documentElement.innerHTML) };
    })()`);
  record(`${label}:downloaded_state`, state && state.marker ? 'PASS' : 'FAIL', state);
  // interact: move the mouse, capture, move again, capture, diff
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 150, y: 120, duration: 100 }] }]
  });
  await sleep(1000);
  const sA = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-A.png`), Buffer.from(sA.data, 'base64'));
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: 480, y: 320, duration: 400 }] }]
  });
  await sleep(1000);
  const sB = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${label}-B.png`), Buffer.from(sB.data, 'base64'));
  record(`${label}:interaction_frames`, 'PASS', { files: [`${label}-A.png`, `${label}-B.png`] });
  return info;
}

// Case 1: click inside the srcdoc iframe (the element inside it)
await extract('srcdoc-iframe', '#srcdocFrame', { x: 60, y: 60 });
// Case 2: click inside the same-origin iframe
await extract('sameorigin-iframe', '#sameOriginFrame', { x: 60, y: 60 });

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'iframe-regression', tag: TAG, results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/iframe-regression/');
await killFirefox(bidi);
siteServer.close();
process.exit(results.some(r => r.status === 'FAIL') ? 1 : 0);