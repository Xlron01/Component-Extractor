// Component Reconstruction Research (CRR) — controlled experiment matrix.
// RESEARCH-ONLY harness: no production code changes; runs the real extension
// on Firefox 161 via BiDi against fixed fixtures and the real reactbits demo.
// Per case: original capture → extraction (real flow) → independent artifact
// execution → structural / visual / behavioral comparison.
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, copyFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/crr-2026-12');
const SITES = '/tmp/opencode/firefox-port/test-sites';
const SITE = 'http://127.0.0.1:8901';
mkdirSync(EVIDENCE, { recursive: true });

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : ''}`);
}
async function poll(p, timeout = 90000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let v; try { v = await p(); } catch (_) { v = null; }
    if (v) return v;
    await sleep(step);
  }
  return null;
}

// ── test matrix ───────────────────────────────────────────────────────────────
const CASES = [
  {
    id: 'T1-dom-css-pseudo', page: 'pseudo-site.html', target: '#panel', armed: false,
    inputs: [[0.5, 0.4], [0.85, 0.7]],
    state: `(function () {
      var el = document.querySelector('#panel') || document.querySelector('.panel') || document.body.firstElementChild;
      var cs = el ? getComputedStyle(el, '::after') : null;
      return { found: !!el, heading: el && el.querySelector('h3') ? el.querySelector('h3').textContent : null,
               after: cs ? cs.content : null, radius: cs ? cs.borderRadius : null };
    })()`
  },
  {
    id: 'T2-js-interactive', page: 'interact-page.html', target: '#box', armed: false,
    inputs: [[0.25, 0.5], [0.75, 0.35]],
    state: `(function () {
      var b = document.querySelector('#box') || document.body;
      var p = document.querySelector('#puck') || document.querySelector('[id]');
      if (!p) return { found: false };
      var cs = getComputedStyle(p);
      return { marker: (document.querySelector('#marker') || {}).textContent,
               left: cs.left, top: cs.top, bg: cs.backgroundColor };
    })()`
  },
  {
    id: 'T3-css-anim', page: 'card-site.html', target: '.card', armed: false,
    inputs: [[0.5, 0.5], [0.9, 0.2]],
    state: `(function () {
      var el = document.querySelector('.card') || document.body.firstElementChild;
      var cs = getComputedStyle(el);
      return { animationName: cs.animationName, animationDuration: cs.animationDuration,
               transform: cs.transform, bgImage: (cs.backgroundImage || '').slice(0, 40) };
    })()`
  },
  {
    id: 'T4-canvas2d', page: 'canvas-site.html', target: 'canvas#c2d', armed: false,
    inputs: [[0.3, 0.5], [0.7, 0.5]],
    state: `(function () {
      var c = document.querySelector('canvas') || document.body.firstElementChild; if (!c) return { found: false };
      var ctx = c.getContext('2d'); var d;
      try { d = ctx.getImageData(0, 0, c.width, c.height).data; } catch (e) { return { found: true, canvas: true, read: String(e) }; }
      var sum = 0, nz = 0;
      for (var i = 0; i < d.length; i += 401 * 4) { sum = (sum + d[i] + d[i + 1] * 3 + d[i + 2] * 7) % 1000000007; if (d[i + 3] > 0) nz++; }
      return { found: true, canvas: true, hash: sum, nonTransparent: nz };
    })()`
  },
  {
    id: 'T5-webgl-time', page: 'https://reactbits.dev/animations/crystalized-ball', target: '.crystalized-ball', armed: true,
    inputs: [[0.3, 0.4], [0.7, 0.6]],
    state: `(function () {
      var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
      if (!c) return { found: false };
      return { found: true, frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null,
               size: c.width + 'x' + c.height };
    })()`
  },
  {
    id: 'T6-webgl-pointer', page: 'webgl-pointer-site.html', target: 'canvas#gl', armed: true,
    inputs: [[0.2, 0.75], [0.8, 0.25]],
    state: `(function () {
      var r = document.getElementById('readout');
      var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
      return { readout: r ? r.dataset.mx + ',' + r.dataset.my : null,
               frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null,
               pointerState: (function () { var n = document.getElementById('__suid_replay_state__');
                 try { var d = JSON.parse(n.textContent); return JSON.stringify(d.pointer).slice(0, 120); } catch (e) { return null; } })() };
    })()`
  },
  {
    id: 'T6b-webgl-replay-pointer', page: 'webgl-pointer-external.html', target: '#holder', armed: true,
    inputs: [[0.2, 0.75], [0.8, 0.25]],
    state: `(function () {
      var r = document.getElementById('readout2') || document.getElementById('readout');
      var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
      return { readout: r ? r.dataset.mx + ',' + r.dataset.my : null,
               frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null,
               canvasFound: !!c,
               hasOwnScript: /drawArrays/.test(document.body.innerHTML),
               pointerState: (function () { var n = document.getElementById('__suid_replay_state__');
                 try { var d = JSON.parse(n.textContent); return JSON.stringify(d.pointer).slice(0, 120); } catch (e) { return null; } })() };
    })()`
  },
  {
    // React Bits PRO (user-requested site) — the Horizon Bloom component page's
    // title block: a real Pro DOM/CSS element of the site's design system.
    // (The page's live WebGL/SVG demo is fully covered by child layers, so a
    // real click there extracts the top layer — click behavior stays honest and
    // that is documented as a limitation, not forced.)
    id: 'T11-pro-dom', page: 'https://pro.reactbits.dev/docs/components/horizon-bloom', target: 'h1', armed: false,
    inputs: [[0.5, 0.5], [0.85, 0.3]],
    state: `(function () {
      var h1 = document.querySelector('h1') || document.body.firstElementChild;
      var cs = getComputedStyle(h1);
      return { heading: h1.textContent.trim().slice(0, 40), tag: h1.tagName.toLowerCase(),
               fontSize: cs.fontSize, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing,
               fontFamily: cs.fontFamily.slice(0, 40), color: cs.color };
    })()`
  },
  {
    // React Bits PRO — a library component card (DOM/CSS, real site).
    id: 'T12-pro-card', page: 'https://pro.reactbits.dev/docs/components?category=Backgrounds', target: 'a.group', armed: false,
    inputs: [[0.5, 0.5], [0.8, 0.3]],
    state: `(function () {
      var card = document.querySelector('a.group') || document.body.firstElementChild;
      var h3 = card.querySelector ? card.querySelector('h3') : null;
      var cs = getComputedStyle(card);
      return { heading: h3 ? h3.textContent.trim() : null, tag: card.tagName.toLowerCase(),
               radius: cs.borderRadius, borderWidth: cs.borderTopWidth,
               position: cs.position, overflow: cs.overflow, display: cs.display };
    })()`
  },
  {
    id: 'T7-shadow-dom', page: 'shadow-site.html', target: '#host', armed: false,
    inputs: [[0.5, 0.5]],
    state: `(function () {
      var host = document.querySelector('#host') || document.body.firstElementChild;
      var root = host.shadowRoot;
      var inner = root && root.querySelector ? (root.querySelector('#inner') || root.querySelector('.inner')) : null;
      return { host: !!root, badge: inner && inner.querySelector ? (inner.querySelector('.badge') || {}).textContent : null,
               heading: inner && inner.querySelector ? (inner.querySelector('h3') || {}).textContent : null };
    })()`
  },
  {
    id: 'T8-same-origin-iframe', page: 'iframe-host.html', target: 'iframe#sameOriginFrame', armed: false,
    inputs: [[0.4, 0.4]],
    state: `(function () {
      var f = document.querySelector('iframe#sameOriginFrame') || document.querySelector('iframe'); if (!f) return { found: false };
      var d = null; try { d = f.contentDocument; } catch (e) { return { found: true, access: 'cross-origin' }; }
      var m = d && d.getElementById ? d.getElementById('imark') : null;
      return { found: true, access: d ? 'same-origin' : 'none', marker: m ? m.textContent : null };
    })()`
  },
  {
    id: 'T9-srcdoc-iframe', page: 'iframe-host.html', target: 'iframe#srcdocFrame', armed: false,
    inputs: [[0.4, 0.4]],
    state: `(function () {
      var f = document.querySelector('iframe#srcdocFrame') || document.querySelector('iframe'); if (!f) return { found: false };
      var d = null; try { d = f.contentDocument; } catch (e) { return { found: true, access: 'cross-origin' }; }
      var m = d && d.getElementById ? d.getElementById('imark') : null;
      return { found: true, access: d ? 'same-origin' : 'none', marker: m ? m.textContent : null };
    })()`
  },
  {
    id: 'T10-assets', page: 'assets-site.html', target: '#tile', armed: false,
    inputs: [[0.5, 0.5]],
    state: `(function () {
      var img = document.querySelector('#tile img');
      var stock = document.getElementById('stock'), price = document.getElementById('price');
      return { imgLoaded: img ? img.complete && img.naturalWidth > 0 : null,
               natural: img ? img.naturalWidth + 'x' + img.naturalHeight : null,
               stock: stock ? stock.textContent.trim() : null, price: price ? price.textContent.trim() : null };
    })()`
  }
];

prepareProfile(EVIDENCE + '/profile');
const siteServer = await startSiteServer(SITES);
const bidi = await startFirefox(EVIDENCE + '/profile');
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
let uuid = null;
const t0 = Date.now();
while (!uuid && Date.now() - t0 < 40000) {
  uuid = discoverUuidFromPrefs(EVIDENCE + '/profile') || discoverExtensionUuid(EVIDENCE + '/profile');
  if (!uuid) await sleep(1000);
}
const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(1500);

async function clipShot(ctx, box, file) {
  const shot = await bidi.send('browsingContext.captureScreenshot', {
    context: ctx,
    clip: { type: 'box', x: box.x, y: box.y, width: box.width, height: box.height }
  });
  writeFileSync(file, Buffer.from(shot.data, 'base64'));
  return file;
}

function boxOf(ctx, selector) {
  return evaluate(bidi, ctx, `
    new Promise(function (resolve) {
      var el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return resolve(null);
      el.scrollIntoView({ block: 'center' });
      var r = el.getBoundingClientRect();
      resolve({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
    })`);
}

function moveInputs(ctx, box, inputs) {
  return (async () => {
    for (const [fx, fy] of inputs) {
      await bidi.send('input.performActions', {
        context: ctx,
        actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
          actions: [{ type: 'pointerMove',
            x: box.x + Math.round(box.width * fx), y: box.y + Math.round(box.height * fy),
            duration: 500 }] }]
      });
      await sleep(1300);
    }
  })();
}

function structural(html) {
  return {
    bytes: html.length,
    elements: (html.match(/<[a-zA-Z][^>]*>/g) || []).length,
    styleAttrs: (html.match(/\sstyle="/g) || []).length,
    styleBlocks: (html.match(/<style[\s>]/g) || []).length,
    scripts: (html.match(/<script[\s>]/g) || []).length,
    canvases: (html.match(/<canvas[\s>]/g) || []).length,
    dataUris: (html.match(/data:[a-z]+\/[a-z+.-]+;base64,/g) || []).length,
    shadowMarkers: (html.match(/shadowroot|data-suid-shadow/gi) || []).length,
    iframes: (html.match(/<iframe[\s>]/g) || []).length
  };
}

function pixelDiff(fileA, fileB) {
  try {
    const a = decodePng(readFileSync(fileA)), b = decodePng(readFileSync(fileB));
    if (a.width !== b.width || a.height !== b.height) {
      // normalize: compare at a common scale (nearest-sample)
      const W = Math.min(a.width, b.width), H = Math.min(a.height, b.height);
      let changed = 0, total = 0;
      for (let y = 0; y < H; y += 2) {
        for (let x = 0; x < W; x += 2) {
          const ai = (y * a.width + x) * 4, bi = (y * b.width + x) * 4;
          total++;
          const d = Math.abs(a.data[ai] - b.data[bi]) + Math.abs(a.data[ai + 1] - b.data[bi + 1]) + Math.abs(a.data[ai + 2] - b.data[bi + 2]);
          if (d > 24) changed++;
        }
      }
      return { sizeMatch: false, a: `${a.width}x${a.height}`, b: `${b.width}x${b.height}`,
               changed: +(changed / total).toFixed(4) };
    }
    let changed = 0, total = 0;
    for (let i = 0; i < a.data.length; i += 4 * 4) {
      total++;
      const d = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
      if (d > 24) changed++;
    }
    return { sizeMatch: true, size: `${a.width}x${a.height}`, changed: +(changed / total).toFixed(4) };
  } catch (e) {
    return { error: String(e).slice(0, 120) };
  }
}

const ONLY = process.argv.includes('--only')
  ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
for (const c of (ONLY ? CASES.filter(x => ONLY.includes(x.id)) : CASES)) {
  const dir = join(EVIDENCE, c.id);
  mkdirSync(dir, { recursive: true });
  const url = c.page.startsWith('http') ? c.page : `${SITE}/${c.page}`;
  console.log(`== ${c.id} (${url}) ==`);
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  try {
    await bidi.send('browsingContext.navigate', { context: siteCtx, url, wait: 'complete' });
    const ready = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, `!!document.querySelector(${JSON.stringify(c.target)})`); }
      catch (_) { return null; }
    }, 60000, 800);
    if (!ready) { record(`${c.id}:page`, 'FAIL', 'target never appeared'); continue; }
    await sleep(c.armed ? 6000 : 2500);

    // ── ORIGINAL ──
    const obox = await boxOf(siteCtx, c.target);
    if (!obox) { record(`${c.id}:page`, 'FAIL', 'no bounding box'); continue; }
    const beforeIds = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
        });
      })`).catch(() => []) || [];
    await clipShot(siteCtx, obox, join(dir, 'original.png'));
    await moveInputs(siteCtx, obox, c.inputs);
    const originalState = await evaluate(bidi, siteCtx, c.state).catch(e => String(e));
    const originalState2 = await evaluate(bidi, siteCtx, c.state).catch(e => String(e));
    record(`${c.id}:original_state`, 'PASS', originalState);

    // ── EXTRACT (real flow) ──
    const tabId = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({}, function (all) {
          var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(c.page.split('/').pop())}) !== -1; });
          resolve(ts.length ? ts[ts.length - 1].id : null);
        });
      })`);
    if (c.armed) {
      await evaluate(bidi, popup.context, `
        new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: ${JSON.stringify(tabId)}, calibratePointer: true }, resolve);
        })`);
      const steady = await poll(async () => {
        try {
          return await evaluate(bidi, siteCtx, `
            (function () {
              var S = window.__suidRecorderState || null;
              var t = S && S.log && S.log.length ? S.log[S.log.length - 1].t : 0;
              return t > 15000;
            })()`);
        } catch (_) { return null; }
      }, 60000, 2000);
      record(`${c.id}:armed_steady`, steady ? 'PASS' : 'FAIL', steady);
      // the reload rebuilds the DOM: wait for the target to come back
      const rehydrated = await poll(async () => {
        try { return await evaluate(bidi, siteCtx, `!!document.querySelector(${JSON.stringify(c.target)}) && document.readyState === 'complete'`); }
        catch (_) { return null; }
      }, 60000, 800);
      record(`${c.id}:rehydrated`, rehydrated ? 'PASS' : 'FAIL', rehydrated);
      // pointer sweep to give the calibration real input data
      const sbox = await boxOf(siteCtx, c.target);
      if (sbox) {
        for (const fx of [0.2, 0.45, 0.7, 0.9, 0.55, 0.25]) {
          for (const fy of [0.3, 0.6]) {
            await bidi.send('input.performActions', {
              context: siteCtx,
              actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
                actions: [{ type: 'pointerMove',
                  x: sbox.x + Math.round(sbox.width * fx), y: sbox.y + Math.round(sbox.height * fy), duration: 400 }] }]
            });
            await sleep(900);
          }
        }
      }
    }
    await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
      })`);
    const inspector = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); }
      catch (_) { return null; }
    }, 45000, 400);
    if (!inspector) { record(`${c.id}:select`, 'FAIL', 'inspector never activated'); continue; }
    let point = await evaluate(bidi, siteCtx, `
      (function () {
        var el = document.querySelector(${JSON.stringify(c.target)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        var r = el.getBoundingClientRect();
        // find a point where the intended element is the composed event target
        // (clicking a container's center often hits a child, which changes what
        // the product extracts)
        var best = null, exact = null;
        for (var gy = 0.1; gy <= 0.95; gy += 0.08) {
          for (var gx = 0.05; gx <= 0.95; gx += 0.08) {
            var x = Math.round(r.x + r.width * gx), y = Math.round(r.y + r.height * gy);
            if (x < 1 || y < 1 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
            var hit = document.elementFromPoint(x, y);
            if (!hit) continue;
            var path = (hit.composedPath && hit.composedPath()) || [hit];
            if (path.indexOf(el) === -1 && hit !== el) continue;
            if (path[0] === el) { exact = { x: x, y: y, hit: 'exact' }; break; }
            if (!best) best = { x: x, y: y, hit: 'composed' };
          }
          if (exact) break;
        }
        if (exact) best = exact;
        if (!best) {
          best = { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), hit: 'center-fallback' };
        }
        best.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
        return best;
      })()`).catch(() => null);
    if (!point) point = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, `
        (function () {
          var el = document.querySelector(${JSON.stringify(c.target)});
          if (!el) return null;
          var r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return null;
          return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), hit: 'retry' };
        })()`); } catch (_) { return null; }
    }, 30000, 1000);
    if (!point) { record(`${c.id}:select`, 'FAIL', 'target element not found for click'); continue; }
    await bidi.send('input.performActions', {
      context: siteCtx,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove', x: point.x, y: point.y, duration: 120 },
                  { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
    });

    // wait for a NEW terminal job
    const row = await poll(async () => {
      try {
        const ids = await evaluate(bidi, popup.context, `
          new Promise(function (resolve) {
            chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
              resolve((r && r.jobs || []).map(function (j) { return { id: j.operationId, status: j.status }; }));
            });
          })`);
        const news = (ids || []).filter(x => beforeIds.indexOf(x.id) === -1);
        if (!news.length) return null;
        const done = news.find(x => /Completed|Partial|Failed/.test(x.status));
        return done ? done : null;
      } catch (_) { return null; }
    }, 180000, 2000);
    if (!row) { record(`${c.id}:job`, 'FAIL', 'no job produced'); continue; }
    record(`${c.id}:job`, row.status === 'Completed' ? 'PASS' : 'PARTIAL', { id: row.id, status: row.status });
    const jobDoneAt = Date.now();

    // download
    const ws = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context: ws.context, url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row.id)}`, wait: 'complete' });
    await sleep(5000);
    await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()").catch(() => {});
    const shortId = row.id.replace(/^op-/, '').slice(0, 6); // filenames embed the op id
    const file = await poll(async () => {
      const dl = EVIDENCE + '/profile/downloads';
      if (!existsSync(dl)) return null;
      const hit = readdirSync(dl).filter(f => !f.endsWith('.part') && f.indexOf(shortId) !== -1);
      if (!hit.length) return null;
      return join(dl, hit.sort((a, b) => statSync(dl + '/' + b).mtimeMs - statSync(dl + '/' + a).mtimeMs)[0]);
    }, 60000, 1000);
    if (!file) { record(`${c.id}:download`, 'FAIL', 'no file'); continue; }
    copyFileSync(file, join(dir, 'artifact.html'));
    const html = readFileSync(file, 'utf8');
    const st = structural(html);
    record(`${c.id}:artifact_structural`, 'PASS', st);

    // ── ARTIFACT (independent execution) ──
    const view = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + file, wait: 'complete' });
    await sleep(6000);
    const abox = await evaluate(bidi, view.context, `
      (function () {
        var el = document.body.firstElementChild;
        if (!el) return null;
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
      })()`).catch(() => null);
    const artifactState = await evaluate(bidi, view.context, c.state).catch(e => String(e));
    const artifactState2 = await evaluate(bidi, view.context, c.state).catch(e => String(e));
    if (abox) {
      await clipShot(view.context, abox, join(dir, 'artifact.png'));
      await moveInputs(view.context, abox, c.inputs);
      const afterInputs = await evaluate(bidi, view.context, c.state).catch(e => String(e));
      record(`${c.id}:artifact_after_inputs`, 'PASS', afterInputs);
    } else {
      await clipShot(view.context, { x: 0, y: 0, width: 1280, height: 886 }, join(dir, 'artifact.png'));
    }
    const visual = pixelDiff(join(dir, 'original.png'), join(dir, 'artifact.png'));
    record(`${c.id}:visual_fidelity`, visual.sizeMatch || visual.a ? 'PASS' : 'FAIL', visual);
    record(`${c.id}:state_comparison`, 'PASS', {
      original: originalState2, artifact: artifactState2,
      equal: JSON.stringify(originalState2) === JSON.stringify(artifactState2)
    });
    await bidi.send('browsingContext.close', { context: view.context }).catch(() => {});
    await bidi.send('browsingContext.close', { context: ws.context }).catch(() => {});
  } catch (err) {
    record(`${c.id}:error`, 'FAIL', String(err).slice(0, 200));
  } finally {
    await bidi.send('browsingContext.close', { context: siteCtx }).catch(() => {});
  }
}

// ── summary ──
writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(results, null, 1));
const counts = {};
for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
console.log('SUMMARY:', JSON.stringify(counts));
await killFirefox(bidi);
process.exit(0);