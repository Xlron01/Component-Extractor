// Get the exact extraction error from the failed iframe jobs.
import { startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox } from './lib/firefox-bidi.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const PROFILE = join(ROOT, 'research/firefox-e2e/iframe-regression/profile-reuse');
prepareProfile(PROFILE);
const siteServer = await startSiteServer(SITES);
const bidi = await startFirefox(PROFILE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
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

// run a fresh iframe extraction and capture the FULL job record
const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'http://127.0.0.1:8901/iframe-host.html', wait: 'complete' });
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
let active = false;
for (let i = 0; i < 40 && !active; i++) {
  await sleep(700);
  try { active = await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'"); } catch (_) {}
}
console.log('inspector active:', active);
const point = await evaluate(bidi, site.context, `
  (function () { var el = document.querySelector('#srcdocFrame'); var r = el.getBoundingClientRect();
    return { x: Math.round(r.x + 60), y: Math.round(r.y + 60) }; })()`);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: point.x, y: point.y, duration: 80 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
// wait for the job
let job = null;
for (let i = 0; i < 40; i++) {
  await sleep(2500);
  job = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        var js = r && r.jobs || [];
        if (!js.length) { resolve(null); return; }
        var last = js[js.length - 1];
        chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: last.operationId }, function (resp) {
          if (!resp || !resp.job) { resolve(null); return; }
          var j = resp.job;
          var html = typeof j.result === 'string' ? j.result : (j.result && j.result.html) || '';
          resolve({ id: j.operationId, status: j.status, sourceUrl: j.sourceUrl,
                    error: j.error || null,
                    diagnostics: (j.diagnostics || []).map(function (d) { return d && d.message; }),
                    resultType: typeof j.result,
                    htmlLen: html.length, htmlHead: html.slice(0, 300),
                    trace: (j.result && j.result.trace) || null,
                    captures: (j.result && j.result.captures) || null });
        });
      });
    })`).catch(() => null);
  if (job && /Completed|Failed|Partial/.test(job.status)) break;
}
console.log('=== THE FAILED IFRAME JOB ===');
console.log(JSON.stringify(job, null, 1));
await killFirefox(bidi);
siteServer.close();
process.exit(0);