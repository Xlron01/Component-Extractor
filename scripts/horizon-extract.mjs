// Horizon Bloom: ARMED extraction of the demo canvas INSIDE the same-origin iframe
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, readFileSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/horizon-extract');
mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(EVIDENCE);
startSiteServer('/tmp/opencode/firefox-port/test-sites');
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
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://pro.reactbits.dev/docs/components/horizon-bloom', wait: 'complete' });
await sleep(12000);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('horizon-bloom') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);
console.log('tabId:', tabId);

// ARM (the recorder hooks all frames' WebGL at document_start)
const arm = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: ${JSON.stringify(tabId)}, calibratePointer: true }, resolve);
  })`);
console.log('arm:', JSON.stringify(arm));
await sleep(6000);
// wait for the reloaded page + the frame canvas
const reh = await poll(async () => {
  try { return await evaluate(bidi, site.context, `!!document.querySelector('iframe') && !!document.querySelector('h1')`); }
  catch (_) { return null; }
}, 60000, 800);
console.log('rehydrated:', reh);
await sleep(15000); // the steady-state recording window

// scroll the demo into view + read the frame canvas state (context type!)
const canvasInfo = await evaluate(bidi, site.context, `
  (function () {
    var f = document.querySelector('iframe');
    f.scrollIntoView({ block: 'center' });
    var d = f.contentDocument;
    var c = d.querySelector('canvas');
    if (!c) return { found: false };
    var g2 = null; try { g2 = c.getContext('webgl2'); } catch (e) {}
    var S = (window.__suidRecorderState ? 'main-frame-recorder' : 'no-main-recorder');
    return { found: true, size: c.width + 'x' + c.height,
             gl2: !!g2, gl2Ok: !!g2 && g2.getParameter(g2.VERSION),
             frameRecorder: (function () { try { return !!f.contentWindow.__suidRecorderState; } catch (e) { return 'x-origin'; } })(),
             fadeOverCanvas: (function () {
               var r = c.getBoundingClientRect();
               var hit = d.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2));
               return hit === c ? 'canvas-exposed' : (hit ? hit.className.toString().slice(0, 30) : 'none'); })() };
  })()`);
console.log('CANVAS:', JSON.stringify(canvasInfo));

// the click INSIDE the frame over the canvas center
const beforeIds = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
    });
  })`).catch(() => []) || [];
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
  })`);
const active = await poll(async () => {
  try { return await evaluate(bidi, site.context, "document.body.style.cursor === 'crosshair'"); }
  catch (_) { return null; }
}, 45000, 500);
console.log('inspector active:', !!active);
const pt = await evaluate(bidi, site.context, `
  (function () {
    var f = document.querySelector('iframe');
    var d = f.contentDocument;
    var c = d.querySelector('canvas');
    var r = c.getBoundingClientRect();
    var x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
    return JSON.stringify({ x: x, y: y });
  })()`);
const P = JSON.parse(pt);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: P.x, y: P.y, duration: 150 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
const row = await poll(async () => {
  try {
    const ids = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          resolve(JSON.stringify((r && r.jobs || []).map(function (j) {
            return { id: j.operationId, status: j.status, error: j.error,
                     frameId: j.sourceFrameId, name: j.componentName };
          })));
        });
      })`);
    const news = JSON.parse(ids).filter(x => beforeIds.indexOf(x.id) === -1);
    if (!news.length) return null;
    const done = news.find(x => /Completed|Partial|Failed/.test(x.status));
    return done || null;
  } catch (_) { return null; }
}, 180000, 1500);
console.log('JOB:', JSON.stringify(row));

// DOWNLOAD via the product's own workspace path (120 s window)
let dlFile = null;
try {
  const ws = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: ws.context,
    url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row.id)}`, wait: 'complete' });
  await sleep(6000);
  await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()").catch(() => {});
  const dlDir = EVIDENCE + '/downloads';
  const base = existsSync(dlDir) ? readdirSync(dlDir).length : 0;
  for (let i = 0; i < 60 && !dlFile; i++) {
    await sleep(2000);
    if (existsSync(dlDir)) {
      const files = readdirSync(dlDir).filter(f => !f.endsWith('.part') && !f.endsWith('.mozlz4'));
      if (files.length > base) dlFile = join(dlDir, files[files.length - 1]);
    }
  }
  console.log('DOWNLOAD:', dlFile || 'FAILED after 120s');
  await bidi.send('browsingContext.close', { context: ws.context }).catch(() => {});
} catch (e) { console.log('download error:', String(e).slice(0, 100)); }

// read the artifact straight from the job record (robust), save, verify independently
if (row && row.id && row.status === 'Completed') {
  const html = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(row.id)} }, function (j) {
        resolve(j && j.result && j.result.html ? j.result.html : null);
      });
    })`).catch(() => null);
  if (!html) {
    // diagnose the record shape once
    const shape = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobGet', operationId: ${JSON.stringify(row.id)} }, function (j) {
          resolve(JSON.stringify(j ? { keys: Object.keys(j), resultKeys: j.result ? Object.keys(j.result) : null,
            status: j.status, resultType: typeof j.result } : null));
        });
      }))`).catch(e => String(e).slice(0, 120));
    console.log('JOB SHAPE:', shape);
  }
  if (html) {
    const file = join(EVIDENCE, 'artifact.html');
    writeFileSync(file, html);
    console.log('ARTIFACT saved:', html.length, 'bytes |', JSON.stringify({
      canvases: (html.match(/<canvas/g) || []).length,
      replayCanvas: html.indexOf('data-suid-generic-replay') !== -1,
      frozenImg: (html.match(/data-suid-canvas-freeze|data-suid-static-fallback/g) || []).length,
      dataUris: (html.match(/data:image\/[a-z+]+;base64,/g) || []).length,
      paywallInArtifact: /rbp-sc|unlock/i.test(html) }));
    const view = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + file, wait: 'complete' });
    await sleep(6000);
    const st = await evaluate(bidi, view.context, `
      (function () {
        var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
        var img = document.querySelector('img[data-suid-canvas-freeze], img[data-suid-static-fallback]') || document.querySelector('img');
        return { canvases: document.querySelectorAll('canvas').length,
                 replay: !!document.querySelector('canvas[data-suid-generic-replay]'),
                 frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null,
                 imgVisible: img ? (getComputedStyle(img).display + '/' + getComputedStyle(img).visibility) : 'no-img',
                 paywallButtons: document.querySelectorAll('.rbp-sc-button').length };
      })()`).catch(e => String(e).slice(0, 140));
    console.log('INDEPENDENT EXECUTION:', JSON.stringify(st));
    const box = await evaluate(bidi, view.context, `
      (function () { var el = document.body.firstElementChild; if (!el) return null;
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`).catch(() => null);
    if (box && box.w > 10) {
      const shot = await bidi.send('browsingContext.captureScreenshot', { context: view.context,
        clip: { type: 'box', x: box.x, y: box.y, width: Math.min(box.w, 1280), height: Math.min(box.h, 886) } });
      writeFileSync(join(EVIDENCE, 'artifact-visual.png'), Buffer.from(shot.data, 'base64'));
      console.log('artifact-visual.png saved');
    }
  } else { console.log('ARTIFACT: no html in job'); }
}
await killFirefox(bidi);
process.exit(0);

async function poll(p, timeout = 90000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v; try { v = await p(); } catch (_) { v = null; }
    if (v) return v;
    await sleep(step);
  }
  return null;
}
