// BUGFIX-FIREFOX-PREVIEW-01 — acceptance tests (Phase G):
//   Test 1: the user's crystalized-ball case (real reactbits.dev, real extension)
//   Test 2: known-good DOM/CSS control with a unique per-run marker
//   Test 3: three-operation isolation (new ids, new results, correct sources)
// Correlation rule (Phase B/H): pre-click id snapshot → wait for a NEW id →
// fetch that job by its operationId. Never "the last completed job".
// Every claim is PASS / PARTIAL / FAIL / NOT TESTED / UNSUPPORTED with evidence.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'acceptance');
const RUN_ID = 'FX-PREVIEW-' + Date.now().toString(36).toUpperCase();
const SITES = '/tmp/opencode/firefox-port/test-sites';

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
async function poll(p, timeout = 30000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await p()) return true; } catch (_) {}
    await sleep(step);
  }
  return false;
}

// selector PRIORITY chain (not document order): the first matching selector wins
const chain = selector => selector.split(',').map(s => `document.querySelector(${JSON.stringify(s.trim())})`).join(' || ');
const boxExpr = selector => `(function () {
  var el = ${chain(selector)};
  if (!el) return null;
  try { document.documentElement.style.scrollBehavior = 'auto'; } catch (_) {}
  var top = el.getBoundingClientRect().top + window.scrollY;
  window.scrollTo(0, Math.max(0, Math.round(top - window.innerHeight / 2)));
  var r = el.getBoundingClientRect();
  return { x: Math.round(Math.min(window.innerWidth - 4, Math.max(4, r.x + r.width / 2))),
           y: Math.round(Math.min(window.innerHeight - 4, Math.max(4, r.y + r.height / 2))) };
})()`;
const identityExpr = (selector, x, y) => `(function () {
  var el = ${chain(selector)};
  if (!el) return null;
  var at = document.elementFromPoint(${x}, ${y});
  return { selected: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(' ')[0] : ''),
           atClickPoint: at ? at.tagName.toLowerCase() + (at.className && typeof at.className === 'string' ? '.' + at.className.trim().split(' ')[0] : '') : null,
           rect: (function () { var r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() };
})()`;

mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(SITES);
const bidi = await startFirefox(join(EVIDENCE, 'profile'));
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip'));

// a DOM/CSS control page with the per-run unique marker (Test 2)
const controlPage = `<!doctype html><html><head><meta charset="utf-8"><title>Control ${RUN_ID}</title>
<style>:root{--ctrl-brand:#0ea5e9}.box{width:320px;padding:24px;border-radius:16px;
background:linear-gradient(135deg,var(--ctrl-brand),#6366f1);color:#fff;font-family:system-ui}
.box h4{margin:0 0 8px}.box .marker{font-weight:700;letter-spacing:1px}</style></head>
<body style="margin:0;background:#f8fafc;display:grid;place-items:center;height:100vh">
<div class="box" id="ctrl-box"><h4>Control component</h4>
<p class="marker">${RUN_ID}</p><p>Unique run marker for identity matching.</p></div></body></html>`;
writeFileSync(join(SITES, 'control-page.html'), controlPage);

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

async function runExtraction(label, url, selector, expectMarker) {
  console.log(`== ${label}: ${url} ==`);
  const tab = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = tab.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url, wait: 'complete' });
  await sleep(url.indexOf('reactbits') !== -1 ? 10000 : 1500);

  const host = url.replace(/^https?:\/\//, '');
  const tabInfo = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(host)}) !== -1; })[0];
        resolve(t ? { id: t.id } : null);
      });
    })`);
  const sel = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabInfo.id)} }, function (r) {
        resolve({ r: r, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
      });
    })`);
  record(`${label}:selection`, sel && sel.r && sel.r.success ? 'PASS' : 'FAIL', sel);
  const active = await poll(async () => {
    try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) { return false; }
  }, 45000, 700);
  record(`${label}:inspector`, active ? 'PASS' : 'FAIL');
  if (!active) return null;

  const box = await evaluate(bidi, siteCtx, boxExpr(selector));
  if (!box) { record(`${label}:target`, 'FAIL', 'element not found'); return null; }
  const identity = await evaluate(bidi, siteCtx, identityExpr(selector, box.x, box.y));
  record(`${label}:element_identity`, identity && identity.atClickPoint ? 'PASS' : 'FAIL', identity);

  // pre-click snapshot (correlation rule)
  const beforeIds = (await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
      });
    })`).catch(() => [])) || [];

  await bidi.send('input.performActions', {
    context: siteCtx,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 },
                { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });

  // poll from a FOREGROUND workspace page (the background popup tab gets
  // discarded under memory pressure, which made its polls read an empty list)
  const wsPoll = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: wsPoll.context, url: `moz-extension://${uuid}/workspace/index.html`, wait: 'complete' });
  await poll(() => evaluate(bidi, wsPoll.context, "document.readyState === 'complete'"), 20000);

  const job = await (async () => {
    for (let i = 0; i < 60; i++) {
      await sleep(2500);
      const ids = await evaluate(bidi, wsPoll.context, `
        new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
            resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
          });
        })`).catch(() => []);
      const added = (ids || []).filter(x => beforeIds.indexOf(x) === -1);
      if (!added.length) continue;
      const detail = await evaluate(bidi, wsPoll.context, `
        new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(added[0])} }, function (r) {
            if (!r || !r.job) { resolve(null); return; }
            var html = typeof r.job.result === 'string' ? r.job.result : (r.job.result && r.job.result.html) || '';
            resolve({ id: r.job.operationId, status: r.job.status, source: r.job.sourceUrl,
                      component: r.job.componentName, htmlLength: html.length,
                      markerInHtml: expectMarker ? html.indexOf(expectMarker) !== -1 : null,
                      hasDataImage: html.indexOf('data:image') !== -1 });
          });
        })`).catch(() => null);
      if (detail && /Completed|Partial|Failed|Cancelled/.test(detail.status)) return detail;
    }
    return null;
  })();
  record(`${label}:new_job`, job && /Completed|Partial/.test(job.status) ? 'PASS' : 'FAIL', job);
  if (!job) { await bidi.send('browsingContext.close', { context: wsPoll.context }).catch(() => {}); return null; }
  if (expectMarker) {
    record(`${label}:marker_in_result`, job.markerInHtml ? 'PASS' : 'FAIL',
      { marker: expectMarker, found: job.markerInHtml, htmlLength: job.htmlLength });
  }
  // the workspace preview must be built from THIS job only
  await bidi.send('browsingContext.navigate', { context: wsPoll.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(job.id)}`, wait: 'complete' });
  await sleep(4500);
  const panel = await evaluate(bidi, wsPoll.context, `
    (function () {
      var f = document.getElementById('previewFrame');
      var cf = document.getElementById('capturedFrames');
      return { heading: (document.getElementById('detailHeading') || {}).textContent,
               srcdocLength: f ? f.srcdoc.length : 0,
               capturedFrames: cf && !cf.hidden ? cf.querySelectorAll('img').length : 0,
               capturedSrc: cf && !cf.hidden && cf.querySelector('img') ? String(cf.querySelector('img').getAttribute('src')).slice(0, 30) : null };
    })()`);
  record(`${label}:workspace_preview`,
    panel && panel.srcdocLength === job.htmlLength && panel.heading === job.component ? 'PASS' : 'FAIL', panel);
  await bidi.send('browsingContext.close', { context: wsPoll.context }).catch(() => {});
  return { job, identity, siteCtx, panel };
}

// ── TEST 3: three isolated operations ─────────────────────────────────────────
const A = await runExtraction('isolation-A', 'https://reactbits.dev/animations/crystalized-ball', '.crystalized-ball, canvas, main h1, main > div');
const B = await runExtraction('isolation-B', 'http://127.0.0.1:8901/control-page.html', '#ctrl-box, .box', RUN_ID);
const C = await runExtraction('isolation-C', 'https://reactbits.dev/backgrounds/micro-slats', '.micro-slats, canvas, main > div');

if (A && B && C) {
  const ids = [A.job.id, B.job.id, C.job.id];
  record('isolation:unique_operation_ids', new Set(ids).size === 3 ? 'PASS' : 'FAIL', ids);
  record('isolation:distinct_sources', new Set([A.job.source, B.job.source, C.job.source]).size === 3 ? 'PASS' : 'FAIL',
    { A: A.job.source, B: B.job.source, C: C.job.source });
  record('isolation:distinct_results', new Set([A.job.htmlLength, B.job.htmlLength, C.job.htmlLength]).size >= 2 ? 'PASS' : 'FAIL',
    { A: A.job.htmlLength, B: B.job.htmlLength, C: C.job.htmlLength });
  record('isolation:B_marker_identity', B.job.markerInHtml ? 'PASS' : 'FAIL', { marker: RUN_ID });
} else {
  record('isolation', 'FAIL', 'one of the three operations did not complete');
}

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'firefox-acceptance', runId: RUN_ID, results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/acceptance/results.json');
await killFirefox(bidi);
siteServer.close();
const bad = results.filter(r => r.status !== 'PASS').length;
console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS / ${bad} FAIL (run ${RUN_ID})`);
process.exit(bad ? 1 : 0);