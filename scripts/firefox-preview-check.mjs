// Focused real-browser investigation: extract elements on real reactbits.dev
// pages and inspect the extraction RESULT (not just the UI): result HTML size,
// whether the workspace preview panel has content, and whether the preview
// renders visible pixels. Separates "preview rendering bug" from
// "extraction produced nothing".
//
// Usage: node scripts/firefox-preview-check.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate, clickAt,
  listContexts, discoverUuidFromPrefs, discoverExtensionUuid, installExtension,
  killFirefox, PICK_DEMO_TARGET
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'preview-profile');
const ZIP = join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip');

const TARGETS = [
  { label: 'bg-micro-slats', url: 'https://reactbits.dev/backgrounds/micro-slats' },
  { label: 'bg-flux-lines', url: 'https://reactbits.dev/backgrounds/flux-lines' },
  { label: 'anim-cards', url: 'https://reactbits.dev/c/animations' },
  { label: 'text-animations', url: 'https://reactbits.dev/c/text-animations' },
  { label: 'components-cards', url: 'https://reactbits.dev/c/components' },
  { label: 'home-hero', url: 'https://reactbits.dev/' }
];

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
async function poll(p, timeout = 25000, step = 700) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await p()) return true; } catch (_) {}
    await sleep(step);
  }
  return false;
}

prepareProfile(PROFILE);
const bidi = await startFirefox(PROFILE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ZIP);
const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' }).catch(() => {});
let uuid = null;
await poll(async () => { uuid = discoverUuidFromPrefs(PROFILE) || discoverExtensionUuid(PROFILE); return !!uuid; }, 40000, 1000);
record('internal_uuid', uuid ? 'PASS' : 'FAIL', uuid);
if (!uuid) { await killFirefox(bidi); process.exit(1); }
const popupUrl = `moz-extension://${uuid}/popup/index.html`;

// Keep the Firefox event page awake: an inspector→background message sent while
// it is suspended is lost silently (no job is created, nothing opens).
let keepaliveOn = true;
(async function keepalive() {
  while (keepaliveOn) {
    try {
      await evaluate(bidi, popupTab.context, `new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidObsStatus' }, function () { resolve(true); });
        setTimeout(function () { resolve(true); }, 2000);
      })`);
    } catch (_) {}
    await sleep(4000);
  }
})();

// A long-lived popup page used to send selection messages (same pattern as the
// E2E harness: explicit tab id, like a real toolbar popup's active-tab fallback).
const popupTab = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popupTab.context, url: popupUrl, wait: 'complete' });
await poll(() => evaluate(bidi, popupTab.context, "document.readyState === 'complete'"), 20000);

for (const target of TARGETS) {
  console.log(`== ${target.label}: ${target.url} ==`);
  const tab = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = tab.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: target.url, wait: 'complete' });
  await poll(() => evaluate(bidi, siteCtx,
    "!document.documentElement.hasAttribute('data-rb-boot') && !!document.querySelector('main')"), 60000);
  await sleep(3000); // let the live demo mount

  const selectResult = await evaluate(bidi, popupTab.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(target.url)}) === 0; })[0];
        if (!t) { resolve({ error: 'tab-not-found' }); return; }
        chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: t.id }, function (r) {
          resolve({ r: r, tabId: t.id, msgErr: chrome.runtime.lastError && chrome.runtime.lastError.message });
        });
      });
    })`);
  record(`${target.label}:selection`, selectResult && selectResult.r && selectResult.r.success ? 'PASS' : 'FAIL', selectResult);
  const inspectorActive = await poll(async () => {
    try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); }
    catch (_) { return false; }
  }, 45000, 700);
  record(`${target.label}:inspector_active`, inspectorActive ? 'PASS' : 'FAIL', inspectorActive);
  if (!inspectorActive) continue;

  const box = await evaluate(bidi, siteCtx, PICK_DEMO_TARGET);
  record(`${target.label}:target`, box ? 'PASS' : 'FAIL', box);
  if (!box) continue;
  const beforeIds = (await evaluate(bidi, popupTab.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
      });
    })`).catch(() => [])) || [];
  await sleep(300);
  await clickAt(bidi, siteCtx, box.x, box.y);
  // the inspector shows a toast the moment the click was handled — the TEXT
  // tells a handled enqueue from a refused one
  const toastText = await poll(async () => {
    try {
      return await evaluate(bidi, siteCtx, `
        (function () {
          var t = document.getElementById('__suid_toast__');
          return t && t.textContent ? t.textContent.trim() : null;
        })()`);
    } catch (_) { return null; }
  }, 15000, 500);
  record(`${target.label}:click_handled`, !!toastText ? 'PASS' : 'FAIL', { toast: toastText });
  // THIS job = an id that did not exist before the click (the list order is
  // not guaranteed, so compare against the pre-click snapshot taken above)

  const jobId = await poll(async () => {
    const ids = await evaluate(bidi, popupTab.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
        });
      })`).catch(() => []);
    const added = (ids || []).filter(x => beforeIds.indexOf(x) === -1);
    return added.length ? added[added.length - 1] : null;
  }, 150000, 2000);

  const terminal = jobId ? await poll(async () => {
    const j = await evaluate(bidi, popupTab.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          var jobs = r && r.jobs || [];
          var job = jobs.filter(function (x) { return x.operationId === ${JSON.stringify(jobId)}; })[0];
          resolve(job ? job.status : null);
        });
      })`).catch(() => null);
    return j && /Completed|Partial|Failed|Cancelled/.test(j);
  }, 150000, 3000) : false;

  const jobDetail = await evaluate(bidi, popupTab.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (r) {
        if (!r || !r.job) { resolve(null); return; }
        var html = typeof r.job.result === 'string' ? r.job.result : (r.job.result && r.job.result.html) || '';
        resolve({
          status: r.job.status,
          sourceUrl: r.job.sourceUrl,
          htmlLength: html.length,
          htmlHead: html.slice(0, 160),
          htmlHasCanvas: /<canvas/i.test(html),
          htmlHasBodyContent: /<body[^>]*>\s*[^<\s]/.test(html) || /<canvas/.test(html),
          thumbnail: !!(r.job.result && (r.job.result.thumbnail || r.job.result.screenshot)),
          failureReasons: r.job.failureReasons || (r.job.result && r.job.result.failureReasons) || null
        });
      });
    })`).catch(e => ({ error: String(e.message) }));
  record(`${target.label}:job`, terminal && jobDetail && /Completed|Partial/.test(jobDetail.status) ? 'PASS' : 'FAIL', jobDetail);

  // what the workspace preview panel receives for this job
  const wsCtx = (await listContexts(bidi)).find(c => c.url.indexOf('/workspace/') !== -1);
  let previewState = null;
  if (wsCtx) {
    previewState = await evaluate(bidi, wsCtx.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (r) {
          var job = r && r.job || {};
          var html = typeof job.result === 'string' ? job.result : (job.result && job.result.html) || '';
          var frame = document.getElementById('previewFrame');
          resolve({
            htmlLength: html.length,
            frameExists: !!frame,
            frameSrcdocLength: frame && frame.srcdoc ? frame.srcdoc.length : 0,
            frameVisible: frame ? !!(frame.offsetWidth || frame.offsetHeight) : null,
            frameOffset: frame ? { w: frame.offsetWidth, h: frame.offsetHeight } : null,
            panel: document.querySelector('[data-view-panel="detail"]') ? !document.querySelector('[data-view-panel="detail"]').hidden : null
          });
        });
      })`).catch(e => ({ error: String(e.message) }));
  }
  record(`${target.label}:workspace_preview_panel`, previewState && previewState.htmlLength > 0 ? 'PASS' : 'FAIL', previewState);

  // render the extracted HTML in a sandboxed frame and count visible pixels
  if (wsCtx && jobDetail && jobDetail.htmlLength > 0) {
    const pixels = await evaluate(bidi, wsCtx.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(jobId)} }, function (r) {
          var html = typeof r.job.result === 'string' ? r.job.result : (r.job.result && r.job.result.html) || '';
          var f = document.createElement('iframe');
          f.setAttribute('sandbox', 'allow-scripts');
          f.style.cssText = 'position:fixed;left:-9999px;width:600px;height:400px;border:0';
          document.body.appendChild(f);
          f.srcdoc = html;
          setTimeout(function () {
            var painted = 'unknown';
            try {
              var doc = f.contentDocument;
              painted = doc ? {
                bodyChildren: doc.body ? doc.body.children.length : 0,
                canvases: doc.querySelectorAll('canvas').length,
                firstTag: doc.body && doc.body.firstElementChild ? doc.body.firstElementChild.tagName : null,
                bodyHeight: doc.body ? doc.body.scrollHeight : 0
              } : 'no-contentDocument(sandbox)';
            } catch (e) { painted = 'ERR ' + e.message; }
            f.remove();
            resolve(painted);
          }, 3500);
        });
      })`).catch(e => ({ error: String(e.message) }));
    record(`${target.label}:rendered_content`, pixels && typeof pixels === 'object' && (pixels.canvases > 0 || pixels.bodyChildren > 0) ? 'PASS' : 'FAIL', pixels);
  }
}

keepaliveOn = false;
writeFileSync(join(EVIDENCE, 'results-preview.json'), JSON.stringify({ tool: 'firefox-preview-check', results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: ' + join(EVIDENCE, 'results-preview.json'));
await killFirefox(bidi);
const bad = results.filter(r => r.status !== 'PASS').length;
console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS / ${bad} FAIL`);
process.exit(0);