// Phase-4 practical verification: re-execute the DOCUMENTED historical case
// (same-origin iframe selection → the iframe's CONTENT is extracted) against
// the historical build (d15b2fd) and the current build, through BOTH flows the
// product ever had: the queue path (suidSelectComponent) and the legacy toggle
// path (injectAndToggle). Never treats selection success as extraction success.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/crr-2026-12/historical-replay');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });

const zip = process.argv[2]; // which build to test
if (!zip) { console.error('usage: node scripts/historical-replay.mjs <path-to-zip>'); process.exit(2); }
await installExtension(bidi, zip);
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(EVIDENCE) || discoverExtensionUuid(EVIDENCE);
  if (!uuid) await sleep(1000);
}
console.log('BUILD:', zip.split('/').slice(-1)[0]);

async function openPopup() {
  const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
  await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
  await sleep(1500);
  return popup;
}

async function clickInsideIframe(siteCtx) {
  // the point over the iframe's inner box — a REAL click lands in the
  // iframe's own document (this is the documented historical interaction)
  const box = await evaluate(bidi, siteCtx, `
    (function () {
      var f = document.querySelector('iframe#sameOriginFrame');
      var r = f.getBoundingClientRect();
      return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
    })()`);
  const b = JSON.parse(box);
  const cx = b.x + Math.round(b.w * 0.5), cy = b.y + Math.round(b.h * 0.5);
  await bidi.send('input.performActions', {
    context: siteCtx,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: cx, y: cy, duration: 150 },
                { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });
  return { cx, cy };
}

async function runQueueFlow(label) {
  const popup = await openPopup();
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: 'http://127.0.0.1:8901/iframe-host.html', wait: 'complete' });
  await sleep(6000);
  const tabId = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('iframe-host') !== -1; });
        resolve(ts.length ? ts[ts.length - 1].id : null);
      });
    })`);
  await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
    })`);
  const active = await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'").catch(() => null);
  const point = await clickInsideIframe(siteCtx);
  await sleep(8000);
  const jobs = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve(JSON.stringify((r && r.jobs || []).slice(-1)));
      });
    })`);
  let job = null;
  try { job = JSON.parse(jobs)[0]; } catch (_) {}
  console.log(`  ${label} (queue): inspector=${!!active} click=(${point.cx},${point.cy}) job=${job ? job.status : 'none'} error=${job && job.error ? job.error : '-'}`);
  await bidi.send('browsingContext.close', { context: siteCtx }).catch(() => {});
  await bidi.send('browsingContext.close', { context: popup.context }).catch(() => {});
  return job;
}

async function runLegacyFlow(label) {
  const popup = await openPopup();
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: 'http://127.0.0.1:8901/iframe-host.html', wait: 'complete' });
  await sleep(6000);
  const tabId = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('iframe-host') !== -1; });
        resolve(ts.length ? ts[ts.length - 1].id : null);
      });
    })`);
  // the legacy contract: inject + toggle in one step, queueMode=false
  await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'injectAndToggle', tabId: ${JSON.stringify(tabId)}, isActive: true }, resolve);
    })`);
  const active = await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'").catch(() => null);
  const point = await clickInsideIframe(siteCtx);
  await sleep(8000);
  const stored = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.storage.local.get('extractedData', function (r) {
        var d = r && r.extractedData;
        resolve(JSON.stringify(d ? { len: (d.html || '').length, mode: d.mode,
          marker: /INNER-RA709XA/.test(d.html || ''), hasBox: /id="ibox"/.test(d.html || '') } : null));
      });
    })`);
  console.log(`  ${label} (legacy): inspector=${!!active} click=(${point.cx},${point.cy}) stored=${stored}`);
  await bidi.send('browsingContext.close', { context: siteCtx }).catch(() => {});
  await bidi.send('browsingContext.close', { context: popup.context }).catch(() => {});
  return stored;
}

await runQueueFlow('QUEUE');
await runLegacyFlow('LEGACY');
await killFirefox(bidi);
process.exit(0);