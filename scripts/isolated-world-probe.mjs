// Focused probe: after the REAL injection path (background `suidSelectComponent`
// → scripting.executeScript), what exists in the ISOLATED content-script world?
//  1. is window.suidExtract (the orchestrator that fires the recorder dump) there?
//  2. does an ISOLATED-world dispatch of __suid_dump_webgl__ reach the MAIN-world
//     recorder (i.e. does the recording node appear)?
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/iso-probe');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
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
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://reactbits.dev/animations/crystalized-ball', wait: 'complete' });
await sleep(9000);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('crystalized-ball') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);
console.log('tabId:', tabId);

// 1. BEFORE injection: the isolated world is empty
const before = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({ target: { tabId: ${JSON.stringify(tabId)} }, func: function () {
      return { suidExtract: typeof window.suidExtract,
               intelInit: window.suidIntelligenceInitialized,
               extractor: typeof window.extractElementData,
               inspector: typeof window.suidInspectorInitialized,
               core: typeof window.SuidIntel };
    }}).then(function (r) { resolve(r && r[0] && r[0].result); });
  })`).catch(e => String(e));
console.log('ISOLATED WORLD (before injection):', JSON.stringify(before));

// 2. the REAL injection path: background suidSelectComponent
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, function (r) { resolve(r); });
  })`);
await sleep(4000);

// 3. AFTER the real injection: does the orchestrator exist?
const after = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({ target: { tabId: ${JSON.stringify(tabId)} }, func: function () {
      return { suidExtract: typeof window.suidExtract,
               intelInit: window.suidIntelligenceInitialized,
               extractor: typeof window.extractElementData,
               inspector: typeof window.suidInspectorInitialized,
               core: typeof window.SuidIntel,
               recorderState: typeof window.__suidRecorderState,
               liveLogLen: (window.__suidRecorderState && window.__suidRecorderState.log) ? window.__suidRecorderState.log.length : null };
    }}).then(function (r) { resolve(r && r[0] && r[0].result); });
  })`).catch(e => String(e));
console.log('ISOLATED WORLD (after real injection):', JSON.stringify(after));
console.log('MAIN WORLD recorder (via BiDi):', JSON.stringify(await evaluate(bidi, site.context, `
  (function () {
    var S = window.__suidRecorderState || null;
    var node = document.getElementById('__suid_webgl_recording__');
    return { recorder: !!S, liveLogLen: S && S.log ? S.log.length : null, node: !!node };
  })()`).catch(e => String(e))));

// 3b. inject intelligence-core.js ALONE and surface the real error
const coreProbe = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({ target: { tabId: ${JSON.stringify(tabId)} }, files: ['content/intelligence-core.js'] })
      .then(function (r) { resolve({ ok: true, r: r }); })
      .catch(function (e) { resolve({ ok: false, err: String(e && e.message || e) }); });
  })`).catch(e => String(e));
console.log('CORE INJECT:', JSON.stringify(coreProbe).slice(0, 400));
const coreState = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({ target: { tabId: ${JSON.stringify(tabId)} }, func: function () {
      return { SuidIntel: typeof window.SuidIntel,
               SuidIntelKeys: (window.SuidIntel && Object.keys(window.SuidIntel)) || null,
               intelInit: window.suidIntelligenceInitialized,
               suidExtract: typeof window.suidExtract,
               globalThisSuidIntel: typeof globalThis.SuidIntel };
    }}).then(function (r) { resolve(r && r[0] && r[0].result); });
  })`).catch(e => String(e));
console.log('AFTER CORE INJECT:', JSON.stringify(coreState));

// 4. does an ISOLATED-world dispatch reach the MAIN-world recorder?
const dispatchTest = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({ target: { tabId: ${JSON.stringify(tabId)} }, func: function () {
      try {
        document.dispatchEvent(new CustomEvent('__suid_dump_webgl__'));
        window.postMessage({ type: '__suid_dump_webgl__' }, '*');
      } catch (e) { return { dispatchError: String(e) }; }
      var node = document.getElementById('__suid_webgl_recording__');
      return { nodeAfterIsolatedDispatch: !!node,
               len: node && node.textContent ? node.textContent.length : 0,
               parsed: (function () { try { var d = JSON.parse(node.textContent); return (d.log || []).length; } catch (e) { return String(e); } })() };
    }}).then(function (r) { resolve(r && r[0] && r[0].result); });
  })`).catch(e => String(e));
console.log('ISOLATED-WORLD DISPATCH RESULT:', JSON.stringify(dispatchTest));

await killFirefox(bidi);
process.exit(0);