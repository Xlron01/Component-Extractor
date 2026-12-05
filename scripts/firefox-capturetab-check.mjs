// Focused check: does the new capture path work from the real background?
//   A) chrome.tabs.captureTab(sourceTabId) called from an extension page
//   B) the extension's own captureCanvas message, sent from the source tab's
//      content-script context (via chrome.scripting.executeScript) — exactly how
//      CanvasFreezeProcessor calls it — while the Workspace is the active tab.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'capturetab-check');
mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(join(EVIDENCE, 'profile'));
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip'));

const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' }).catch(() => {});
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(join(EVIDENCE, 'profile')) || discoverExtensionUuid(join(EVIDENCE, 'profile'));
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);

const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'http://127.0.0.1:8901/source-a.html', wait: 'complete' });
await sleep(1500);
const siteTabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('source-a') !== -1; })[0];
      resolve(t ? t.id : null);
    });
  })`);
console.log('site tab:', siteTabId);

// the API surface in this extension context
const surface = await evaluate(bidi, popup.context, `
  (function () {
    return {
      chromeTabsCaptureTab: typeof chrome.tabs.captureTab === 'function',
      chromeTabsCaptureVisibleTab: typeof chrome.tabs.captureVisibleTab === 'function',
      hasPlatformAdapter: typeof SUIDPlatform !== 'undefined' || true
    };
  })()`);
console.log('extension page API surface:', JSON.stringify(surface));

// A) captureTab signature variations from the extension page
const variants = {
  'callback + {format:png}': `new Promise(function (res) { chrome.tabs.captureTab(${siteTabId}, { format: 'png' }, function (d) {
      res({ len: d ? d.length : 0, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
    }); })`,
  'promise + {format:png}': `chrome.tabs.captureTab(${siteTabId}, { format: 'png' }).then(function (d) { return { len: d ? d.length : 0 }; }).catch(function (e) { return { err: String(e.message).slice(0, 120) }; })`,
  'promise + {}': `chrome.tabs.captureTab(${siteTabId}, {}).then(function (d) { return { len: d ? d.length : 0 }; }).catch(function (e) { return { err: String(e.message).slice(0, 120) }; })`,
  'promise only tabId': `chrome.tabs.captureTab(${siteTabId}).then(function (d) { return { len: d ? d.length : 0 }; }).catch(function (e) { return { err: String(e.message).slice(0, 120) }; })`,
  'browser.* promise': `browser.tabs.captureTab(${siteTabId}, { format: 'png' }).then(function (d) { return { len: d ? d.length : 0 }; }).catch(function (e) { return { err: String(e.message).slice(0, 120) }; })`,
  'browser.* callback': `new Promise(function (res) { browser.tabs.captureTab(${siteTabId}, { format: 'png' }, function (d) {
      res({ len: d ? d.length : 0, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
    }); })`
};
for (const [label, expr] of Object.entries(variants)) {
  const out = await evaluate(bidi, popup.context, expr).catch(e => ({ error: String(e.message).slice(0, 140) }));
  console.log('A) ' + label, '->', JSON.stringify(out));
}

// B) the extension's own captureCanvas from the source tab's content script
const capB = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({
      target: { tabId: ${siteTabId} },
      func: () => new Promise(res => {
        var c = document.getElementById('src-canvas');
        var r = c.getBoundingClientRect();
        chrome.runtime.sendMessage({ action: 'captureCanvas',
          rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
          scale: window.devicePixelRatio || 1 }, res);
      })
    }, function (results) {
      var out = results && results[0] && results[0].result;
      resolve(out ? { success: out.success, len: out.dataUrl ? out.dataUrl.length : 0, err: out.error || null, meta: out.meta || null } : { error: 'no result' });
    });
  })`);
console.log('B) extension captureCanvas (content-script path):', JSON.stringify(capB));

// C) same, after the Workspace becomes the active tab
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidOpenWorkspace' }, function () { resolve(true); });
  })`);
await sleep(2500);
const active = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (t) {
      resolve(t && t[0] ? { id: t[0].id, workspace: String(t[0].url).indexOf('/workspace/') !== -1 } : null);
    });
  })`);
console.log('active tab now:', JSON.stringify(active));
const capC = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.scripting.executeScript({
      target: { tabId: ${siteTabId} },
      func: () => new Promise(res => {
        var c = document.getElementById('src-canvas');
        var r = c.getBoundingClientRect();
        chrome.runtime.sendMessage({ action: 'captureCanvas',
          rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
          scale: window.devicePixelRatio || 1 }, res);
      })
    }, function (results) {
      var out = results && results[0] && results[0].result;
      resolve(out ? { success: out.success, len: out.dataUrl ? out.dataUrl.length : 0, err: out.error || null, meta: out.meta || null } : { error: 'no result' });
    });
  })`);
console.log('C) captureCanvas with WORKSPACE active:', JSON.stringify(capC));
if (capC && capC.success) {
  const png = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.scripting.executeScript({
        target: { tabId: ${siteTabId} },
        func: () => new Promise(res => {
          var c = document.getElementById('src-canvas');
          var r = c.getBoundingClientRect();
          chrome.runtime.sendMessage({ action: 'captureCanvas',
            rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
            scale: window.devicePixelRatio || 1 }, function (out) { res(out && out.dataUrl || null); });
        })
      }, function (results) { resolve(results && results[0] && results[0].result || null); });
    })`);
  if (png) {
    writeFileSync(join(EVIDENCE, 'frame-workspace-active.png'), Buffer.from(png.split(',')[1], 'base64'));
    console.log('saved: research/firefox-e2e/capturetab-check/frame-workspace-active.png');
  }
}
await killFirefox(bidi);
siteServer.close();
process.exit(0);