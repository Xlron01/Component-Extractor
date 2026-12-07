// Focused debug: reproduce the Horizon Bloom h1 extraction through the real
// flow and print the job's error/diagnostics verbatim.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/crr-2026-12/horizon-debug');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(EVIDENCE) || discoverExtensionUuid(EVIDENCE);
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);
const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://pro.reactbits.dev/docs/components/horizon-bloom', wait: 'complete' });
await sleep(9000);

const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('horizon-bloom') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);
console.log('tabId:', tabId);
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
  })`);
const active = await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'").catch(() => null);
console.log('inspector active:', active);
const point = await evaluate(bidi, site.context, `
  (function () {
    var el = document.querySelector('h1');
    var r = el.getBoundingClientRect();
    el.scrollIntoView({ block: 'center' });
    r = el.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) });
  })()`);
const p = JSON.parse(point);
console.log('click point:', p);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: p.x, y: p.y, duration: 120 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
await sleep(9000);
const jobs = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      resolve(JSON.stringify((r && r.jobs || []).slice(-2).map(function (j) {
        return { id: j.operationId, status: j.status, error: j.error,
                 diagnostics: (j.diagnostics || []).slice(-4),
                 componentName: j.componentName, sourceUrl: j.sourceUrl, frameId: j.sourceFrameId };
      })));
    });
  })`);
console.log('JOBS:', jobs);
await killFirefox(bidi);
process.exit(0);