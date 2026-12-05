import { startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox } from './lib/firefox-bidi.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = join(ROOT, 'research/firefox-e2e/gate-profile');
prepareProfile(PROFILE);
const bidi = await startFirefox(PROFILE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(PROFILE) || discoverExtensionUuid(PROFILE);
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);
const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://reactbits.dev/animations/crystalized-ball', wait: 'complete' });
await sleep(9000);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('crystalized-ball') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);
// 1. BEFORE arm: the gate state
const before = await evaluate(bidi, site.context, `
  (function () {
    var el = document.documentElement;
    var c = document.querySelector('.crystalized-ball');
    return { gate: el.getAttribute('data-suid-recorder'),
             recorderReady: window.__suidRecorderReady === true,
             hasCanvas: !!document.querySelector('canvas'),
             canvasCount: document.querySelectorAll('canvas').length,
             ballChildren: c ? c.children.length : null,
             ballTag: c ? c.firstElementChild && c.firstElementChild.tagName : null };
  })()`);
console.log('BEFORE ARM:', JSON.stringify(before));
// 2. arm
const arm = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: ${JSON.stringify(tabId)}, calibratePointer: false }, resolve);
  })`);
console.log('arm:', JSON.stringify(arm));
// 3. wait for the reload + gate
await sleep(6000);
let after = null;
for (let i = 0; i < 20; i++) {
  after = await evaluate(bidi, site.context, `
    (function () {
      var el = document.documentElement;
      var node = document.getElementById('__suid_webgl_recording__');
      var c = document.querySelector('.crystalized-ball');
      return { gate: el.getAttribute('data-suid-recorder'),
               recorderReady: window.__suidRecorderReady === true,
               recNode: !!node,
               recLogLen: node && node.textContent ? JSON.parse(node.textContent).log.length : 0,
               hasCanvas: !!document.querySelector('canvas'),
               canvasType: (function () { var cv = document.querySelector('canvas'); if (!cv) return null;
                 var g = cv.getContext('webgl2') || cv.getContext('webgl'); return g ? 'webgl' : (cv.getContext('2d') ? '2d' : 'none'); })(),
               ballChildren: c ? c.children.length : null };
    })()`).catch(() => null);
  if (after && after.gate !== null && after.gate !== undefined) break;
  await sleep(1500);
}
console.log('AFTER ARM:', JSON.stringify(after));
// 4. force a dump exactly like the orchestrator does and inspect the log
const dump = await evaluate(bidi, site.context, `
  new Promise(function (resolve) {
    doc_dispatch();
    function doc_dispatch() {
      try {
        document.dispatchEvent(new CustomEvent('__suid_dump_webgl__'));
        window.postMessage({ type: '__suid_dump_webgl__' }, '*');
      } catch (e) { resolve({ dispatchError: String(e) }); return; }
    }
    setTimeout(function () {
      var node = document.getElementById('__suid_webgl_recording__');
      var log = null;
      if (node && node.textContent) {
        try { var d = JSON.parse(node.textContent); log = { entries: (d.log || []).length, contexts: (d.contexts || []).length, pointers: (d.pointers || []).length }; } catch (e) { log = { parseError: String(e) }; }
      }
      resolve({ recNode: !!node, log: log, gate: document.documentElement.getAttribute('data-suid-recorder') });
    }, 1500);
  })`);
console.log('DUMP RESULT:', JSON.stringify(dump));
await killFirefox(bidi);
process.exit(0);
