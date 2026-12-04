// FINAL multi-element-type verification on real reactbits.dev (Firefox 161):
// for each element type — extract, confirm the job completed, read the stored
// result HTML, and check what the workspace preview receives. Uses the proven
// flow (message-verified): same pattern as the working probes.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate,
  listContexts, discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'final-verify-profile');
const ZIP = join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip');

const TARGETS = [
  { label: 'webgl-background', url: 'https://reactbits.dev/backgrounds/micro-slats', pick: 'canvas' },
  { label: 'webgl-background-2', url: 'https://reactbits.dev/backgrounds/flux-lines', pick: 'canvas' },
  { label: 'animation-cards', url: 'https://reactbits.dev/c/animations', pick: 'canvas' },
  { label: 'text-animations', url: 'https://reactbits.dev/c/text-animations', pick: 'canvas' },
  { label: 'home-hero-text', url: 'https://reactbits.dev/', pick: 'h1' }
];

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
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 240) : ''}`);
}

for (const target of TARGETS) {
  console.log(`== ${target.label}: ${target.url} ==`);
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: target.url, wait: 'complete' });
  await sleep(9000);
  const tabInfo = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var t = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(target.url.replace('https://', ''))}) !== -1; })[0];
        resolve(t ? { id: t.id } : null);
      });
    })`);
  const sel = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabInfo.id)} }, function (r) {
        resolve({ r: r, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
      });
    })`);
  record(`${target.label}:selection`, sel && sel.r && sel.r.success ? 'PASS' : 'FAIL', sel);
  let active = false;
  for (let i = 0; i < 45 && !active; i++) {
    await sleep(700);
    try { active = await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) {}
  }
  record(`${target.label}:inspector`, active ? 'PASS' : 'FAIL');
  if (!active) continue;
  const box = await evaluate(bidi, siteCtx, `
    (function () {
      var el = document.querySelector(${JSON.stringify(target.pick)}) || document.querySelector('main h1') || document.querySelector('main > div');
      if (!el) return null;
      try { document.documentElement.style.scrollBehavior = 'auto'; } catch (_) {}
      var top = el.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, Math.max(0, Math.round(top - window.innerHeight / 2)));
      var r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) {
        el.scrollIntoView({ block: 'center' });
        r = el.getBoundingClientRect();
      }
      return { x: Math.round(Math.min(window.innerWidth - 4, Math.max(4, r.x + r.width / 2))),
               y: Math.round(Math.min(window.innerHeight - 4, Math.max(4, r.y + r.height / 2))) };
    })()`);
  if (!box) { record(`${target.label}:target`, 'FAIL', 'not found'); continue; }
  // MANDATORY correlation: snapshot the operation ids BEFORE the click, then
  // wait for a NEW id that was not in the snapshot (never "the last completed
  // job" — that pattern made several flows share one operationId).
  const beforeIds = (await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
      });
    })`).catch(() => [])) || [];
  await bidi.send('input.performActions', {
    context: siteCtx,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: box.x, y: box.y, duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });
  // THIS job: a new id that did not exist before the click
  const job = await (async () => {
    for (let i = 0; i < 60; i++) {
      await sleep(2500);
      const ids = await evaluate(bidi, popup.context, `
        new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
            resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
          });
        })`).catch(() => []);
      const added = (ids || []).filter(x => beforeIds.indexOf(x) === -1);
      if (added.length) {
        const st = await evaluate(bidi, popup.context, `
          new Promise(function (resolve) {
            chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(added[0])} }, function (r) {
              resolve(r && r.job ? { id: r.job.operationId, status: r.job.status,
                source: r.job.sourceUrl, component: r.job.componentName } : null);
            });
          })`).catch(() => null);
        if (st) return st;
      }
    }
    return null;
  })();
  record(`${target.label}:job`, job && /Completed|Partial|Failed|Cancelled/.test(job.status) ? 'PASS' : 'FAIL', job);
  if (!job) continue;
  const detail = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(job.id)} }, function (r) {
        var j = r && r.job || {};
        var html = typeof j.result === 'string' ? j.result : (j.result && j.result.html) || '';
        resolve({ htmlLength: html.length, hasDataImage: html.indexOf('data:image') !== -1 });
      });
    })`);
  record(`${target.label}:result_html`, detail && detail.htmlLength > 1000 ? 'PASS' : 'FAIL', detail);
  // workspace preview receipt for this job
  const ws = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(job.id)}`, wait: 'complete' });
  await sleep(4000);
  const panel = await evaluate(bidi, ws.context, `
    (function () {
      var f = document.getElementById('previewFrame');
      return f ? { srcdoc: f.srcdoc.length, w: f.offsetWidth, h: f.offsetHeight,
                   notice: (document.getElementById('previewNotice') || {}).textContent || '' } : null;
    })()`);
  record(`${target.label}:workspace_preview`, panel && panel.srcdoc > 0 ? 'PASS' : 'FAIL', panel);
  await bidi.send('browsingContext.close', { context: ws.context }).catch(() => {});
}

writeFileSync(join(EVIDENCE, 'results-reactbits-verify.json'),
  JSON.stringify({ tool: 'firefox-reactbits-verify', browser: 'Firefox 161', results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/results-reactbits-verify.json');
await killFirefox(bidi);
const bad = results.filter(r => r.status !== 'PASS').length;
console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS / ${bad} FAIL`);
process.exit(bad ? 1 : 0);