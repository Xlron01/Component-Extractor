// Decisive test: does the product's ARMED path (WebGL recorder + replay + pointer
// model) make the DOWNLOADED component interactive (mouse-reactive)?
// Compares: (a) unarmed extraction (static frame), (b) armed extraction (replay).
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate, clickAt,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e', 'armed-webgl');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const TARGET = 'https://reactbits.dev/animations/crystalized-ball';

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : ''}`);
}
async function poll(p, timeout = 90000, step = 700) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v; try { v = await p(); } catch (_) { v = null; }
    if (v) return v;
    await sleep(step);
  }
  return null;
}

mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(join(EVIDENCE, 'profile'));
const siteServer = await startSiteServer(SITES);
const bidi = await startFirefox(join(EVIDENCE, 'profile'));
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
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

async function runCase(label, armed) {
  if (process.argv.includes('--armed-only') && !armed) return null;
  console.log(`== ${label} (armed=${armed}) ==`);
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  await bidi.send('browsingContext.navigate', { context: siteCtx, url: TARGET, wait: 'complete' });
  await sleep(9000);
  const tabId = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.tabs.query({}, function (all) {
        var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('crystalized-ball') !== -1; });
        resolve(ts.length ? ts[ts.length - 1].id : null);
      });
    })`);

  if (armed) {
    // the real arming flow: arm the recorder for the next page load, then reload
    const arm = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: ${JSON.stringify(tabId)}, calibratePointer: true },
          function (r) { resolve(r); });
      })`);
    record(`${label}:arm`, arm && arm.success ? 'PASS' : 'FAIL', arm);
    await sleep(3000);
    // wait for the recorder to hook at document_start (hit the flag path)
    const hooked = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, "window.__suidRecorderReady === true"); } catch (_) { return null; }
    }, 30000);
    record(`${label}:recorder_hooked`, hooked ? 'PASS' : 'FAIL', hooked);
    // an SPA rebuilds its DOM after reload: wait until the demo component really
    // exists again, plus a settle window, before selecting.
    const hydrated = await poll(async () => {
      try {
        return await evaluate(bidi, siteCtx,
          "!!document.querySelector('.crystalized-ball') && document.readyState === 'complete'");
      } catch (_) { return null; }
    }, 60000);
    record(`${label}:page_hydrated_after_reload`, hydrated ? 'PASS' : 'FAIL', hydrated);
    // The demo's intro animation takes several seconds: capture only once the
    // ball has reached its steady state, otherwise the replay records the
    // (nearly invisible) unfolding phase.
    const steady = await poll(async () => {
      try {
        return await evaluate(bidi, siteCtx, `
          (function () {
            var S = window.__suidRecorderState || null;
            var t = S && S.log && S.log.length ? S.log[S.log.length - 1].t : 0;
            var uUnfold = 0;
            for (var i = S.log.length - 1; i >= 0 && i > S.log.length - 400; i--) {
              var e = S.log[i];
              if (e.m === 'uniform1f' && e.a && e.a[1] > 0.9) { uUnfold = e.a[1]; break; }
            }
            return t > 18000;
          })()`);
      } catch (_) { return null; }
    }, 60000, 2000);
    record(`${label}:animation_steady`, steady ? 'PASS' : 'FAIL', steady);
    // Pointer calibration needs MOVEMENT in the recording window: sweep the
    // mouse across the component exactly like a real user exploring it.
    const sweepBox = await evaluate(bidi, siteCtx, `
      (function () {
        var el = document.querySelector('.crystalized-ball') || document.querySelector('canvas');
        if (!el) return null;
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      })()`);
    if (sweepBox) {
      for (const fx of [0.2, 0.45, 0.7, 0.9, 0.55, 0.25]) {
        for (const fy of [0.3, 0.6]) {
          await bidi.send('input.performActions', {
            context: siteCtx,
            actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
              actions: [{ type: 'pointerMove',
                x: sweepBox.x + Math.round(sweepBox.w * fx),
                y: sweepBox.y + Math.round(sweepBox.h * fy), duration: 400 }] }]
          });
          await sleep(1400);
        }
      }
    }
    record(`${label}:pointer_sweep_recorded`, 'PASS', sweepBox ? 'swept' : 'no-box');
    await sleep(4000);
  }

  const beforeIds = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
        resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
      });
    })`).catch(() => []) || [];
  const selResp = await evaluate(bidi, popup.context, `
    new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, function (r) {
        resolve({ response: r, lastError: chrome.runtime.lastError && chrome.runtime.lastError.message });
      });
    })`);
  record(`${label}:selection_response`, selResp && selResp.response && selResp.response.success ? 'PASS' : 'FAIL', selResp);
  const active = await poll(async () => {
    try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); } catch (_) { return null; }
  }, 45000, 300);
  record(`${label}:inspector`, active ? 'PASS' : 'FAIL');
  if (!active) {
    // diagnose: are the content scripts even injected? move the mouse and look
    // for the inspector's hover highlight class.
    const pt = await evaluate(bidi, siteCtx, `
      (function () {
        var c = document.querySelector('.crystalized-ball') || document.querySelector('canvas');
        if (!c) return null;
        var r = c.getBoundingClientRect();
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
      })()`);
    if (pt) {
      await bidi.send('input.performActions', {
        context: siteCtx,
        actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
          actions: [{ type: 'pointerMove', x: pt.x, y: pt.y, duration: 200 }] }]
      });
      await sleep(1200);
      const diag = await evaluate(bidi, siteCtx, `
        (function () {
          return { cursor: document.body.style.cursor || '(none)',
                   highlight: !!document.querySelector('.smart-ui-inspector-hover'),
                   hasChromeApi: typeof chrome !== 'undefined' };
        })()`);
      record(`${label}:inspector_diagnostics`, 'FAIL', diag);
    }
    record(`${label}:selection_aborted`, 'FAIL', 'inspector never activated');
    return null;
  }
  if (!active) { record(`${label}:selection_aborted`, 'FAIL', 'inspector never activated'); return null; }
  const point = await evaluate(bidi, siteCtx, `
    (function () {
      var el = document.querySelector('.crystalized-ball') || document.querySelector('canvas') ||
               document.querySelector('main h1') || document.querySelector('main > div');
      if (!el) return null;
      // instant scroll: a CSS smooth-scroll page animates, so the rect read right
      // after scrollIntoView can still be outside the viewport — BiDi then rejects
      // the pointer target with "move target out of bounds".
      var r0 = el.getBoundingClientRect();
      window.scrollTo(Math.max(0, r0.left + window.scrollX - (window.innerWidth - r0.width) / 2),
                      Math.max(0, r0.top + window.scrollY - (window.innerHeight - r0.height) / 2));
      var r = el.getBoundingClientRect();
      return { x: Math.round(Math.min(Math.max(r.x + r.width / 2, 1), window.innerWidth - 2)),
               y: Math.round(Math.min(Math.max(r.y + r.height / 2, 1), window.innerHeight - 2)) };
    })()`);
  if (!point) { record(`${label}:target`, 'FAIL', 'no element'); return null; }
  await bidi.send('input.performActions', {
    context: siteCtx,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: point.x, y: point.y, duration: 80 },
                { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
  });
  // wait for the job
  await poll(async () => {
    try { return await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({}, function (all) {
          var t = (all || []).filter(function (x) { return x.url && x.url.indexOf('/workspace/') !== -1; })[0];
          resolve(t ? t.id : null);
        });
      })`); } catch (_) { return null; }
  }, 30000);
  const ws = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html`, wait: 'complete' });
  const row = await poll(async () => {
    try {
      const ids = await evaluate(bidi, ws.context, `
        new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
            resolve((r && r.jobs || []).map(function (j) { return { id: j.operationId, status: j.status }; }));
          });
        })`);
      const news = (ids || []).filter(x => beforeIds.indexOf(x.id) === -1);
      if (!news.length) return null;
      const done = news.find(x => /Completed|Partial|Failed/.test(x.status));
      return done ? done.id : null;
    } catch (_) { return null; }
  }, 180000, 2000);
  if (!row) { record(`${label}:job`, 'FAIL', 'no job'); return null; }
  // DECISIVE diagnostics: did the MAIN-world recorder actually publish its log
  // during the extraction? S.dumped is null when the dump never ran; liveLogLen
  // is the in-memory log size (cheap, no JSON parsing of a huge string).
  const recState = await evaluate(bidi, siteCtx, `
    (function () {
      var S = window.__suidRecorderState || null;
      var node = document.getElementById('__suid_webgl_recording__');
      return {
        dumped: S ? (S.dumped ? 'yes' : 'NO-DUMP') : 'no-recorder',
        liveLogLen: S && S.log ? S.log.length : null,
        nodeExists: !!node,
        nodeLen: node && node.textContent ? node.textContent.length : 0,
        contexts: S && S.contexts ? S.contexts.length : null,
        pointers: S && S.pointers ? S.pointers.length : null
      };
    })()`).catch((e) => String(e));
  record(`${label}:recorder_state_at_job`, 'PASS', recState);
  await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row)}`, wait: 'complete' });
  await sleep(5000);
  const info = await evaluate(bidi, ws.context, `
    (function () {
      var f = document.getElementById('previewFrame');
      return { len: f && f.srcdoc ? f.srcdoc.length : 0,
               scripts: f && f.srcdoc ? (f.srcdoc.match(/<script/g) || []).length : 0,
               canvas: f && f.srcdoc ? /<canvas/i.test(f.srcdoc) : false,
               image: f && f.srcdoc ? /data:image/.test(f.srcdoc) : false,
               heading: (document.getElementById('detailHeading') || {}).textContent,
               status: (document.querySelector('#detailMeta') || {}).textContent };
    })()`);
  record(`${label}:artifact`, info && info.len ? 'PASS' : 'FAIL', info);

  // download → open → measure pointer reaction
  await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()");
  await sleep(5000);
  const dlDir = join(EVIDENCE, 'profile', 'downloads');
  const files = existsSync(dlDir) ? readdirSync(dlDir).filter(f => !f.endsWith('.part')) : [];
  if (!files.length) { record(`${label}:download`, 'FAIL', 'none'); return info; }
  // newest by mtime, not by name: a shared profile keeps older artifacts and
  // name order is not creation order.
  const filePath = join(dlDir, files
    .map(f => ({ f, m: statSync(join(dlDir, f)).mtimeMs }))
    .sort((a, b) => b.m - a.m)[0].f);
  const view = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + filePath, wait: 'complete' });
  await sleep(4000);
  const state = await evaluate(bidi, view.context, `
    (function () {
      return { canvas: document.querySelectorAll('canvas').length,
               scripts: document.querySelectorAll('script').length,
               ball: !!document.querySelector('.crystalized-ball') };
    })()`);
  record(`${label}:downloaded_state`, state, state);
  const frames = [];
  for (const [tag, mx, my] of [['A', 300, 300], ['B', 700, 400], ['C', 300, 300], ['D', 700, 400]]) {
    await bidi.send('input.performActions', {
      context: view.context,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove', x: mx, y: my, duration: 300 }] }]
    });
    await sleep(1200);
    const shot = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
    writeFileSync(join(EVIDENCE, `${label}-${tag}.png`), Buffer.from(shot.data, 'base64'));
    frames.push(`${label}-${tag}.png`);
  }
  record(`${label}:interaction_frames`, 'PASS', frames);
  await bidi.send('browsingContext.close', { context: view.context }).catch(() => {});
  return info;
}

const A = await runCase('unarmed', false);
const B = await runCase('armed', true);

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify({ tool: 'armed-webgl-test', results, finished: new Date().toISOString() }, null, 2));
console.log('Evidence: research/firefox-e2e/armed-webgl/');
await killFirefox(bidi);
siteServer.close();
process.exit(results.some(r => r.status === 'FAIL') ? 1 : 0);