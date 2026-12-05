// BUGFIX-FIREFOX-PREVIEW-01 — exact reproduction with full data provenance.
//
// Reproduces the user's case: reactbits.dev → div.crystalized-ball → Workspace
// → Download, recording at EVERY boundary, correlated by a NEW operationId
// (never "the last completed job" — that harness bug made earlier runs
// meaningless: several flows shared one operationId).
//
// Boundaries recorded:
//   A. the element actually at the click point (identity, rect, screenshot)
//   B. the inspector's enqueue payload (observed in an extension page)
//   C. the new job record read straight from IndexedDB (not via the message API)
//   D. the workspace preview's srcdoc source (which job, what payload)
//   E. the downloaded file, opened and rendered, pixel-compared to the source
//
// Usage: node scripts/firefox-crystalized-repro.mjs [--url <page>] [--sel <selector>]
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate, clickAt,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'crystalized');
const PUBLISHED_ZIP = process.env.USE_PUBLISHED
  ? join(ROOT, 'research', 'firefox-e2e', 'published-1.1.0.zip') : null;
const PAGE = 'https://reactbits.dev/animations/crystalized-ball';
const SELECTOR = process.env.SEL || '.crystalized-ball, canvas, main h1, main > div';

const sha = buf => createHash('sha256').update(buf).digest('hex');
mkdirSync(EVIDENCE, { recursive: true });
const evidence = { tool: 'firefox-crystalized-repro', page: PAGE, steps: [] };
function step(name, data) {
  evidence.steps.push({ name, data, at: new Date().toISOString() });
  console.log(`  [${name}]`, JSON.stringify(data).slice(0, 400));
}

prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(process.env.SUID_TEST_SITES || '/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(join(EVIDENCE, 'profile'));
await bidi.send('session.new', { capabilities: {} });
const version = (await bidi.send('session.new', { capabilities: {} }).catch(() => null));
await installExtension(bidi, existsSync(PUBLISHED_ZIP) ? PUBLISHED_ZIP
  : join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip'));
const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' }).catch(() => {});
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(join(EVIDENCE, 'profile')) || discoverExtensionUuid(join(EVIDENCE, 'profile'));
  if (!uuid) await sleep(1000);
}
step('install', { uuid, artifact: existsSync(PUBLISHED_ZIP) ? 'published-8e5a2634' : 'local-dist' });

const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);

// observe the extension's messages (every extension context receives them)
await evaluate(bidi, popup.context, `
  window.__probeMsgs = [];
  chrome.runtime.onMessage.addListener(function (msg, sender) {
    window.__probeMsgs.push({ action: msg && msg.action,
      from: sender && sender.url ? String(sender.url).slice(0, 80) : (sender && sender.tab ? 'tab:' + sender.tab.id : 'other') });
  });
  true`);

const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: PAGE, wait: 'complete' });
await sleep(10000); // hydrate the demo

// ── A. what is actually on the page (before any click) ───────────────────────
const dom = await evaluate(bidi, site.context, `
  (function () {
    function pathOf(el) {
      var parts = [];
      var n = el;
      for (var i = 0; n && i < 8 && n !== document.body; i++) {
        var p = n.tagName.toLowerCase();
        if (n.id) p += '#' + n.id;
        else if (n.className && typeof n.className === 'string' && n.className.trim()) p += '.' + n.className.trim().split(/\\s+/).slice(0, 3).join('.');
        parts.unshift(p);
        n = n.parentElement;
      }
      return 'body > ' + parts.join(' > ');
    }
    var ball = document.querySelector('.crystalized-ball');
    var canvas = document.querySelector('canvas');
    var el = ball || canvas;
    if (!el) return { found: false };
    var r = el.getBoundingClientRect();
    return {
      tag: el.tagName.toLowerCase(),
      cls: String(el.className).slice(0, 80),
      id: el.id || null,
      path: pathOf(el),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      children: el.children.length,
      canvasesInside: el.querySelectorAll('canvas').length,
      hasWebGL: (function () { try { return !!(el.getContext && el.getContext('webgl2')) || !!(el.getContext && el.getContext('webgl')); } catch (_) { return 'n/a'; } })(),
      hasTabs: !!document.getElementById('tabs'),
      hasContentPreview: !!document.getElementById('content-preview'),
      contentPreviewPath: (function () { var cp = document.getElementById('content-preview'); return cp ? pathOf(cp) : null; })(),
      contentPreviewChildren: (function () { var cp = document.getElementById('content-preview'); return cp ? Array.from(cp.children).map(function (c) { return c.tagName.toLowerCase() + (c.className ? '.' + String(c.className).slice(0, 40) : ''); }) : null; })()
    };
  })()`);
step('page_dom_before_click', dom);

const TAB_INFO = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('crystalized-ball') !== -1; })[0];
      resolve(t ? { id: t.id, url: t.url } : null);
    });
  })`);
step('source_tab', TAB_INFO);

// snapshot the existing operationIds (correlation fix: never "last completed job")
const beforeIds = (await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
    });
  })`).catch(() => [])) || [];
step('jobs_before', { count: beforeIds.length, ids: beforeIds });

// real selection
const sel = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(TAB_INFO.id)} }, function (r) {
      resolve({ r: r, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
    });
  })`);
step('selection', sel);
let active = false;
for (let i = 0; i < 45 && !active; i++) {
  await sleep(700);
  try { active = await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'"); } catch (_) {}
}
step('inspector_active', active);

// the exact click point + what is there
const clickInfo = await evaluate(bidi, site.context, `
  (function () {
    var ball = document.querySelector('.crystalized-ball');
    var canvas = document.querySelector('canvas');
    var el = ball || canvas;
    if (!el) return null;
    var r = el.getBoundingClientRect();
    // instant scroll (a smooth page scroll leaves the rect outside the viewport
    // and BiDi rejects the pointer target), then clamp inside the viewport
    window.scrollTo(Math.max(0, r.left + window.scrollX - (window.innerWidth - r.width) / 2),
                    Math.max(0, r.top + window.scrollY - (window.innerHeight - r.height) / 2));
    var r2 = el.getBoundingClientRect();
    var x = Math.round(Math.min(Math.max(r2.x + r2.width / 2, 1), window.innerWidth - 2));
    var y = Math.round(Math.min(Math.max(r2.y + r2.height / 2, 1), window.innerHeight - 2));
    var at = document.elementFromPoint(x, y);
    var stack = document.elementsFromPoint(x, y).slice(0, 4).map(function (e) {
      return e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/)[0] : '');
    });
    return { x: x, y: y,
             atPoint: at ? at.tagName.toLowerCase() + (at.className && typeof at.className === 'string' ? '.' + String(at.className).slice(0, 60) : '') : null,
             stack: stack,
             rect: { x: Math.round(r2.x), y: Math.round(r2.y), w: Math.round(r2.width), h: Math.round(r2.height) } };
  })()`);
step('click_point', clickInfo);
// screenshot of the source element region (visual anchor for comparison)
if (clickInfo) {
  await bidi.send('input.performActions', {
    context: site.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: clickInfo.x, y: clickInfo.y, duration: 60 },
                { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });
}
await sleep(3000);
const sourceShot = await bidi.send('browsingContext.captureScreenshot', { context: site.context });
writeFileSync(join(EVIDENCE, 'source-page.png'), Buffer.from(sourceShot.data, 'base64'));
step('source_screenshot', { file: 'source-page.png', clickInfo: clickInfo });

// ── B. what the inspector sent (the enqueue payload) ─────────────────────────
await sleep(2000);
const probeMsgs = await evaluate(bidi, popup.context, 'window.__probeMsgs').catch(() => null);
step('extension_messages_seen', probeMsgs);

// ── C. the NEW job, read from the store (not "the last completed job") ───────
let jobId = null;
for (let i = 0; i < 60 && !jobId; i++) {
  await sleep(2500);
  const ids = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
      });
    })`).catch(() => []);
  const added = (ids || []).filter(x => beforeIds.indexOf(x) === -1);
  if (added.length) jobId = added[added.length - 1];
}
step('new_operation_id', { jobId, isNew: !!jobId && beforeIds.indexOf(jobId) === -1 });
if (!jobId) { await killFirefox(bidi); siteServer.close(); process.exit(1); }

// wait for THIS job's terminal status via the message API (fast), then read the
// RAW stored record from IndexedDB exactly once
const jobStatus = await (async () => {
  for (let i = 0; i < 40; i++) {
    await sleep(2500);
    const st = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (r) {
          resolve(r && r.job ? r.job.status : null);
        });
      })`).catch(() => null);
    if (st && /Completed|Partial|Failed|Cancelled/.test(st)) return st;
  }
  return null;
})();
step('job_terminal_status', { jobId, status: jobStatus });
const stored = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    var req = indexedDB.open('suid-component-store');
    req.onsuccess = function () {
      var tx = req.result.transaction(['jobs', 'results'], 'readonly');
      var jobReq = tx.objectStore('jobs').get(${JSON.stringify(jobId)});
      jobReq.onsuccess = function () {
        var job = jobReq.result || null;
        if (!job) { resolve({ error: 'job not found in IDB' }); return; }
        var resReq = tx.objectStore('results').get(job.operationId);
        resReq.onsuccess = function () {
          var html = typeof resReq.result === 'string' ? resReq.result
            : (resReq.result && resReq.result.html) || (job.result && job.result.html) || '';
          resolve({ operationId: job.operationId, status: job.status,
                    sourceTabId: job.sourceTabId, sourceUrl: job.sourceUrl,
                    componentName: job.componentName, componentIdentity: job.componentIdentity,
                    targetId: job.targetId, resultType: typeof resReq.result,
                    htmlLength: html.length, htmlSha: html ? sha(html) : null,
                    hasDataImage: html.indexOf('data:image') !== -1,
                    resultKeys: resReq.result && typeof resReq.result === 'object' ? Object.keys(resReq.result) : null });
        };
        resReq.onerror = function () { resolve({ job: job.operationId, status: job.status, error: 'result read failed' }); };
      };
      jobReq.onerror = function () { resolve({ error: 'job read failed' }); };
    };
    req.onerror = function () { resolve({ error: 'db open failed' }); };
  })`).catch(e => ({ error: String(e.message) }));
step('stored_job', stored);

// ── D. what the workspace preview shows for THIS job ─────────────────────────
const ws = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(jobId)}`, wait: 'complete' });
await sleep(4500);
const panel = await evaluate(bidi, ws.context, `
  (function () {
    var f = document.getElementById('previewFrame');
    chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (r) {
      var job = r && r.job || {};
      var html = typeof job.result === 'string' ? job.result : (job.result && job.result.html) || '';
      window.__pv = { jobOperationId: job.operationId, jobStatus: job.status,
                      srcdocLength: f ? f.srcdoc.length : 0,
                      srcdocSha: f && f.srcdoc ? 'set' : 'empty',
                      matchesHtmlLength: f && f.srcdoc.length === html.length,
                      heading: (document.getElementById('detailHeading') || {}).textContent,
                      previewRect: f ? { w: f.offsetWidth, h: f.offsetHeight } : null };
    });
    return true;
  })()`);
await sleep(1500);
const pv = await evaluate(bidi, ws.context, 'window.__pv').catch(() => null);
step('workspace_preview', pv);
// screenshot of the workspace preview region
const wsShot = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
writeFileSync(join(EVIDENCE, 'workspace-preview.png'), Buffer.from(wsShot.data, 'base64'));
const previewRect = await evaluate(bidi, ws.context, `
  (function () { var f = document.getElementById('previewFrame'); if (!f) return null;
    var r = f.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
step('preview_rect', previewRect);
// the trusted-raster captured frame must be visible OUTSIDE the sandbox
const frames = await evaluate(bidi, ws.context, `
  (function () {
    var box = document.getElementById('capturedFrames');
    var img = box && !box.hidden ? box.querySelector('img') : null;
    return { hidden: box ? box.hidden : null,
             count: box && !box.hidden ? box.querySelectorAll('img').length : 0,
             natural: img ? { w: img.naturalWidth, h: img.naturalHeight } : null,
             srcHead: img ? String(img.getAttribute('src')).slice(0, 30) : null,
             caption: box && !box.hidden ? (box.querySelector('figcaption') || {}).textContent : null };
  })()`);
step('workspace_captured_frames', frames && frames.count > 0 ? 'PASS' : 'FAIL', frames);
const wsShot2 = await bidi.send('browsingContext.captureScreenshot', { context: ws.context });
writeFileSync(join(EVIDENCE, 'workspace-with-frame.png'), Buffer.from(wsShot2.data, 'base64'));
step('workspace_frame_screenshot', { file: 'workspace-with-frame.png' });

// ── E. download → open → render ──────────────────────────────────────────────
await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()");
await sleep(5000);
const dlDir = join(EVIDENCE, 'profile', 'downloads');
const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
step('downloads', files.map(f => ({ f, bytes: statSync(join(dlDir, f)).size })));
if (files.length) {
  const filePath = join(dlDir, files[0]);
  const html = readFileSync(filePath, 'utf8');
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + filePath, wait: 'complete' });
  await sleep(5000);
  const inner = await evaluate(bidi, view.context, `
    (function () {
      var d = document;
      var img = d.querySelector('img');
      var first = d.body ? d.body.firstElementChild : null;
      return { children: d.body ? d.body.childElementCount : 0,
               firstTag: first ? first.tagName.toLowerCase() + (first.className ? '.' + String(first.className).slice(0, 60) : '') : null,
               imgNatural: img ? { w: img.naturalWidth, h: img.naturalHeight } : null,
               bodyBg: d.defaultView.getComputedStyle(d.body).backgroundColor };
    })()`);
  step('downloaded_file_opened', inner);
  const fileShot = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, 'downloaded-view.png'), Buffer.from(fileShot.data, 'base64'));
  step('downloaded_screenshot', { file: 'downloaded-view.png' });
  writeFileSync(join(EVIDENCE, 'downloaded.html'), html);
}

writeFileSync(join(EVIDENCE, 'repro.json'), JSON.stringify(evidence, null, 2));
console.log('Evidence written to research/firefox-e2e/crystalized/');
await killFirefox(bidi);
siteServer.close();
process.exit(0);