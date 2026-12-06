// Does this demo's rendering actually depend on the pointer? Arm, sweep the
// mouse across the component, dump the recording, and analyze which uniforms
// vary with pointer position vs. with time.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

async function poll(p, timeout = 90000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v; try { v = await p(); } catch (_) { v = null; }
    if (v) return v;
    await sleep(step);
  }
  return null;
}
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/pointer-corr');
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
await bidi.send('browsingContext.navigate', { context: site.context, url: 'http://127.0.0.1:8901/webgl-pointer-external.html', wait: 'complete' });
await sleep(9000);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('webgl-pointer-external') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: ${JSON.stringify(tabId)}, calibratePointer: true }, resolve);
  })`);
await sleep(8000);
const reh = await poll(async () => {
  try { return await evaluate(bidi, site.context, "!!document.querySelector('#gl2') && window.__suidRecorderReady === true"); }
  catch (_) { return null; }
}, 60000, 800);
console.log('rehydrated:', reh);
await sleep(17000); // animation steady state + pointer data window
// sweep the mouse across the ball
const box = await evaluate(bidi, site.context, `
  (function () {
    var el = document.querySelector('#gl2') || document.querySelector('canvas');
    var r = el.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
  })()`);
const b = JSON.parse(box);
for (const fx of [0.15, 0.4, 0.65, 0.9, 0.5, 0.2]) {
  for (const fy of [0.25, 0.75]) {
    await bidi.send('input.performActions', {
      context: site.context,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove',
          x: b.x + Math.round(b.w * fx), y: b.y + Math.round(b.h * fy), duration: 400 }] }]
    });
    await sleep(1200);
  }
}
const dump = await evaluate(bidi, site.context, `
  new Promise(function (resolve) {
    document.dispatchEvent(new CustomEvent('__suid_dump_webgl__'));
    window.postMessage({ type: '__suid_dump_webgl__' }, '*');
    setTimeout(function () {
      var node = document.getElementById('__suid_webgl_recording__');
      resolve(node ? node.textContent : null);
    }, 2500);
  })`);
if (dump) {
  writeFileSync(join(EVIDENCE, 'recording.json'), dump);
  console.log('recording saved:', dump.length, 'bytes');
} else {
  console.log('DUMP FAILED');
}
await killFirefox(bidi);
process.exit(0);