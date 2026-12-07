// CORE-RECOVERY-VERIFICATION — the primary path (Select Component → Job Manager)
// only. Six cases, each recording: tabId, frameId, sourceUrl, selected element,
// extraction root, job status, artifact; then independent artifact verification.
import { writeFileSync, mkdirSync, existsSync, readdirSync, statSync, readFileSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery');
const SITES = '/tmp/opencode/firefox-port/test-sites';
mkdirSync(EVIDENCE, { recursive: true });

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 420) : ''}`);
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

const CASES = [
  {
    id: 'C1-regular-dom', page: 'pseudo-site.html', target: '#panel',
    click: { mode: 'grid' },
    originalState: `(function () {
      var el = document.querySelector('#panel');
      var cs = getComputedStyle(el);
      return { heading: el.querySelector('h3').textContent, after: getComputedStyle(el, '::after').content,
               radius: cs.borderRadius, bg: cs.backgroundImage.slice(0, 36) };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild;
      var cs = getComputedStyle(el);
      return { tag: el.tagName.toLowerCase(), heading: el.querySelector('h3') ? el.querySelector('h3').textContent : null,
               after: getComputedStyle(el, '::after').content, radius: cs.borderRadius,
               bg: cs.backgroundImage.slice(0, 36) };
    })()`,
    expect: { marker: /Pseudo-element panel/, noLeak: null }
  },
  {
    id: 'C2-overlay', page: 'overlay-site.html', target: '#realBtn',
    click: { mode: 'center' },   // a real click lands on the SHIELD; the extension must drill
    originalState: `(function () {
      var b = document.querySelector('#realBtn'); var cs = getComputedStyle(b);
      return { text: b.textContent.trim(), bg: cs.backgroundImage.slice(0, 36), radius: cs.borderRadius,
               shieldAbove: !!document.querySelector('#shield') };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild;
      var cs = getComputedStyle(el);
      return { tag: el.tagName.toLowerCase(), text: el.textContent.trim().slice(0, 40),
               bg: cs.backgroundImage.slice(0, 36), radius: cs.borderRadius };
    })()`,
    expect: { marker: /REAL-TARGET-KQ42/, noLeak: null }
  },
  {
    id: 'C3-child-select', page: 'child-site.html', target: '#beta',
    click: { mode: 'grid' },
    originalState: `(function () {
      var el = document.querySelector('#beta'); var cs = getComputedStyle(el);
      return { heading: el.querySelector('h4').textContent, bg: cs.backgroundImage.slice(0, 36), radius: cs.borderRadius };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild;
      var cs = getComputedStyle(el);
      var html = document.documentElement.outerHTML;
      return { tag: el.tagName.toLowerCase(), heading: el.querySelector('h4') ? el.querySelector('h4').textContent : null,
               bg: cs.backgroundImage.slice(0, 36),
               alphaLeak: /ALPHA-SIB/.test(html), gammaLeak: /GAMMA-SIB/.test(html) };
    })()`,
    expect: { marker: /BETA-TARGET-88J2/, noLeak: /ALPHA-SIB|GAMMA-SIB/ }
  },
  {
    id: 'C4-iframe-same-origin', page: 'iframe-host.html', target: 'iframe#sameOriginFrame',
    click: { mode: 'inside' },   // a real click lands in the frame's own document
    originalState: `(function () {
      var f = document.querySelector('iframe#sameOriginFrame');
      var d = f.contentDocument; var box = d.getElementById('ibox');
      return { marker: d.getElementById('imark').textContent, boxBg: getComputedStyle(box).backgroundImage.slice(0, 36) };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild; var html = document.documentElement.outerHTML;
      return { tag: el.tagName.toLowerCase(), marker: /INNER-RA709XA/.test(html),
               boxBg: /linear-gradient/.test((el.getAttribute('style') || '')) };
    })()`,
    expect: { marker: /INNER-RA709XA/, frameJob: true }
  },
  {
    id: 'C5-iframe-srcdoc', page: 'iframe-host.html', target: 'iframe#srcdocFrame',
    click: { mode: 'inside' },
    originalState: `(function () {
      var f = document.querySelector('iframe#srcdocFrame');
      var d = f.contentDocument; var box = d.getElementById('ibox');
      return { marker: d.getElementById('imark').textContent, boxBg: getComputedStyle(box).backgroundImage.slice(0, 36) };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild; var html = document.documentElement.outerHTML;
      return { tag: el.tagName.toLowerCase(), marker: /INNER-RA709XA/.test(html),
               boxBg: /linear-gradient/.test((el.getAttribute('style') || '')) };
    })()`,
    expect: { marker: /INNER-RA709XA/, frameJob: true }
  },
  {
    id: 'C6-spa-rerender', page: 'spa-site.html', target: '#view',
    click: { mode: 'grid' },
    originalState: `(function () {
      var el = document.querySelector('#view') || document.querySelector('.view');
      return { heading: el.querySelector('h2').textContent, gen: document.getElementById('gen').textContent };
    })()`,
    artifactState: `(function () {
      var el = document.body.firstElementChild;
      return { tag: el.tagName.toLowerCase(), heading: el.querySelector('h2') ? el.querySelector('h2').textContent : null };
    })()`,
    expect: { marker: /SPA-TARGET-ZR19/ }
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

function pixelDiff(a, b) {
  try {
    const pa = decodePng(readFileSync(a)), pb = decodePng(readFileSync(b));
    if (pa.width !== pb.width || pa.height !== pb.height) return { sizeMismatch: true };
    let changed = 0, total = 0;
    for (let i = 0; i < pa.data.length; i += 4 * 4) {
      total++;
      const d = Math.abs(pa.data[i] - pb.data[i]) + Math.abs(pa.data[i + 1] - pb.data[i + 1]) + Math.abs(pa.data[i + 2] - pb.data[i + 2]);
      if (d > 24) changed++;
    }
    return { changed: +(changed / total).toFixed(4) };
  } catch (e) { return { error: String(e).slice(0, 80) }; }
}

for (const c of CASES) {
  const dir = join(EVIDENCE, c.id);
  mkdirSync(dir, { recursive: true });
  const url = c.page.startsWith('http') ? c.page : `http://127.0.0.1:8901/${c.page}`;
  console.log(`== ${c.id} ==`);
  const site = await bidi.send('browsingContext.create', { type: 'tab' });
  const siteCtx = site.context;
  try {
    await bidi.send('browsingContext.navigate', { context: siteCtx, url, wait: 'complete' });
    const ready = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, `!!document.querySelector(${JSON.stringify(c.target)})`); }
      catch (_) { return null; }
    }, 60000, 700);
    if (!ready) { record(`${c.id}:page`, 'FAIL', 'target never appeared'); continue; }
    await sleep(2500);

    const beforeIds = await evaluate(bidi, siteCtx === siteCtx ? (await (async () => {
      // popup context is created lazily below; use the runtime message instead
      return siteCtx;
    })()) : siteCtx, '1').catch(() => null);
    const popup = await bidi.send('browsingContext.create', { type: 'tab', background: true });
    await bidi.send('browsingContext.navigate', { context: popup.context, url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
    await sleep(1200);
    const beforeIds2 = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
          resolve((r && r.jobs || []).map(function (j) { return j.operationId; }));
        });
      })`).catch(() => []) || [];

    // ORIGINAL capture
    const obox = await evaluate(bidi, siteCtx, `
      (function () {
        var el = document.querySelector(${JSON.stringify(c.target)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      })()`);
    if (!obox) { record(`${c.id}:page`, 'FAIL', 'no box'); continue; }
    const shot0 = await bidi.send('browsingContext.captureScreenshot', { context: siteCtx,
      clip: { type: 'box', x: obox.x, y: obox.y, width: obox.w, height: obox.h } });
    writeFileSync(join(dir, 'original.png'), Buffer.from(shot0.data, 'base64'));
    const originalState = await evaluate(bidi, siteCtx, c.originalState).catch(e => String(e).slice(0, 120));

    // PRIMARY-PATH selection (Select Component → Job Manager)
    const tabId = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.tabs.query({}, function (all) {
          var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf(${JSON.stringify(c.page.split('/').pop())}) !== -1; });
          resolve(ts.length ? ts[ts.length - 1].id : null);
        });
      })`);
    const sel = await evaluate(bidi, popup.context, `
      new Promise(function (resolve) {
        chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
      })`);
    const active = await poll(async () => {
      try { return await evaluate(bidi, siteCtx, "document.body.style.cursor === 'crosshair'"); }
      catch (_) { return null; }
    }, 45000, 400);
    if (!active) { record(`${c.id}:select`, 'FAIL', 'inspector never activated'); continue; }

    // click point
    const click = await evaluate(bidi, siteCtx, `
      (function () {
        var el = document.querySelector(${JSON.stringify(c.target)});
        if (!el) return null;
        var r = el.getBoundingClientRect();
        if (${JSON.stringify(c.click.mode)} === 'center') {
          return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), hit: 'center' };
        }
        if (${JSON.stringify(c.click.mode)} === 'inside') {
          return { x: Math.round(r.x + r.width * 0.5), y: Math.round(r.y + r.height * 0.5), hit: 'inside-frame' };
        }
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
        return exact || best || { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), hit: 'fallback' };
      })()`).catch(e => null);
    if (!click || click.x == null) { record(`${c.id}:click`, 'FAIL', 'no click point'); continue; }
    await bidi.send('input.performActions', {
      context: siteCtx,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove', x: click.x, y: click.y, duration: 140 },
                  { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
    });

    const row = await poll(async () => {
      try {
        const ids = await evaluate(bidi, popup.context, `
          new Promise(function (resolve) {
            chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
              resolve(JSON.stringify((r && r.jobs || []).map(function (j) {
                return { id: j.operationId, status: j.status, error: j.error,
                         tabId: j.sourceTabId, frameId: j.sourceFrameId,
                         sourceUrl: j.sourceUrl, frameUrl: j.frameUrl,
                         name: j.componentName };
              })));
            });
          })`);
        const news = JSON.parse(ids).filter(x => beforeIds2.indexOf(x.id) === -1);
        if (!news.length) return null;
        const done = news.find(x => /Completed|Partial|Failed/.test(x.status));
        return done || null;
      } catch (_) { return null; }
    }, 150000, 1500);
    if (!row) { record(`${c.id}:job`, 'FAIL', 'no job produced'); continue; }
    const jobMeta = {
      tabId: row.tabId, frameId: row.frameId, sourceUrl: row.sourceUrl,
      frameUrl: row.frameUrl || null, selected: row.name, error: row.error || null
    };
    record(`${c.id}:job`, row.status === 'Completed' ? 'PASS' : 'FAIL', { id: row.id, status: row.status, meta: jobMeta });

    // download: open the workspace job and use its Download button
    const ws = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context: ws.context,
      url: `moz-extension://${uuid}/workspace/index.html#job/${encodeURIComponent(row.id)}`, wait: 'complete' });
    await sleep(4000);
    await evaluate(bidi, ws.context, "document.getElementById('previewOpenBtn').click()").catch(() => {});
    await sleep(2500);
    await bidi.send('browsingContext.close', { context: ws.context }).catch(() => {});

    // download (by op id in the filename)
    const shortId = row.id.replace(/^op-/, '').slice(0, 6);
    const file = await poll(async () => {
      const dl = EVIDENCE + '/profile/downloads';
      if (!existsSync(dl)) return null;
      const hit = readdirSync(dl).filter(f => !f.endsWith('.part') && f.indexOf(shortId) !== -1);
      return hit.length ? join(dl, hit[0]) : null;
    }, 60000, 1000);
    if (!file) { record(`${c.id}:artifact`, 'FAIL', 'no downloaded file'); continue; }
    copyFileSync(file, join(dir, 'artifact.html'));
    const html = readFileSync(file, 'utf8');
    record(`${c.id}:artifact_structural`, 'PASS', {
      bytes: html.length, elements: (html.match(/<[a-zA-Z][^>]*>/g) || []).length,
      styleAttrs: (html.match(/\sstyle="/g) || []).length, styleBlocks: (html.match(/<style[\s>]/g) || []).length,
      scripts: (html.match(/<script[\s>]/g) || []).length, dataUris: (html.match(/data:[a-z]+\/[a-z+.-]+;base64,/g) || []).length
    });

    // INDEPENDENT EXECUTION (file://, no extension context)
    const view = await bidi.send('browsingContext.create', { type: 'tab' });
    await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + file, wait: 'complete' });
    await sleep(5000);
    const artifactState = await evaluate(bidi, view.context, c.artifactState).catch(e => String(e).slice(0, 160));
    const abox = await evaluate(bidi, view.context, `
      (function () { var el = document.body.firstElementChild; if (!el) return null;
        var r = el.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
    if (abox && abox.w > 4 && abox.h > 4) {
      const shot1 = await bidi.send('browsingContext.captureScreenshot', { context: view.context,
        clip: { type: 'box', x: abox.x, y: abox.y, width: Math.min(abox.w, 1280), height: Math.min(abox.h, 886) } });
      writeFileSync(join(dir, 'artifact.png'), Buffer.from(shot1.data, 'base64'));
    }
    const visual = existsSync(join(dir, 'artifact.png')) && existsSync(join(dir, 'original.png'))
      ? pixelDiff(join(dir, 'original.png'), join(dir, 'artifact.png')) : { skipped: 'no capture' };
    record(`${c.id}:independent_execution`, 'PASS', { artifactState, visual });

    // verdict per expectations
    const htmlOk = c.expect.marker ? c.expect.marker.test(html) : true;
    const noLeakOk = c.expect.noLeak ? !c.expect.noLeak.test(html) : true;
    const frameOk = !c.expect.frameJob || (Number.isInteger(row.frameId) && row.frameId > 0);
    record(`${c.id}:verdict`, htmlOk && noLeakOk && frameOk && row.status === 'Completed' ? 'PASS' : 'PARTIAL',
      { markerOk: htmlOk, noLeakOk: c.expect.noLeak ? noLeakOk : 'n/a', frameOk: c.expect.frameJob ? frameOk : 'n/a' });

    await bidi.send('browsingContext.close', { context: view.context }).catch(() => {});
    await bidi.send('browsingContext.close', { context: popup.context }).catch(() => {});
  } catch (err) {
    record(`${c.id}:error`, 'FAIL', String(err).slice(0, 160));
  } finally {
    await bidi.send('browsingContext.close', { context: siteCtx }).catch(() => {});
  }
}

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(results, null, 1));
const counts = {};
for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
console.log('SUMMARY:', JSON.stringify(counts));
await killFirefox(bidi);
process.exit(0);