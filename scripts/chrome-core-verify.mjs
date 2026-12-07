// Chrome verification of the core recovery cases (primary queue path) via CDP.
// Chrome is a LOCAL extracted binary with an ISOLATED profile — the user's own
// Chrome profile is never touched.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const WebSocket = require('/tmp/opencode/firefox-port/tools/node_modules/ws/index.js');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/chrome');
mkdirSync(EVIDENCE, { recursive: true });
const EXT = '/tmp/chrome-ext';
const SITE = 'http://127.0.0.1:8901';
const PORT = 9300 + (process.pid % 400); // a unique port per run: a stale
// browser on a fixed port silently answers the CDP calls of a new run

const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 380) : ''}`);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const { startSiteServer } = await import('./lib/firefox-bidi.mjs');
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const CHROME = '/tmp/cft/chrome-linux64/chrome';
const profile = '/tmp/chrome-verify-profile';
// stale Chrome instances (55+ processes were observed) make extension loading
// flaky — clear them before launch. The user's own Chrome is not running on
// this machine (verified), so only automation instances are affected.
import { execSync } from 'node:child_process';
try { execSync('pkill chrome || true', { timeout: 5000 }); } catch (_) {}
try { execSync('rm -rf ' + profile, { timeout: 10000 }); } catch (_) {}
for (let i = 0; i < 20; i++) {           // wait until every Chrome is really gone
  let alive = 0;
  try { alive = execSync('pgrep -c chrome || true', { timeout: 5000 }).toString().trim(); } catch (_) {}
  if (alive === '0' || alive === '') break;
  await sleep(1000);
}
await sleep(1000);

const proc = spawn(CHROME, [
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`,
  `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check',
  '--disable-sync', '--disable-extensions-except=' + EXT,
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  '--window-size=1280,900', 'about:blank'
], { stdio: ['ignore', 'ignore', require('node:fs').openSync('/tmp/chrome-launch.log', 'a')],
  detached: true,
  // the harness environment is stripped of the display variables; without them
  // the browser UI never fully initializes and --load-extension silently fails
  // the detached harness environment (setsid/nohup) lacks the display variables
  // entirely (3000+ vars, no DISPLAY) — hardcode the session's known values
  env: Object.assign({}, process.env, { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-1',
    SUID_SENTINEL: 'spec-check' }) });
console.log('chrome pid', proc.pid);

// wait for CDP
let version = null;
for (let i = 0; i < 40 && !version; i++) {
  await sleep(500);
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
    version = await res.json();
  } catch (_) {}
}
if (!version) { console.error('CDP never came up'); process.exit(1); }
console.log('CDP:', version.Browser);

const ws = new WebSocket(version.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 256 * 1024 * 1024 });
let mid = 0;
const pending = new Map();
const events = [];
ws.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
  } else if (msg.method) events.push(msg);
});
await new Promise(r => ws.on('open', r));
function send(method, params, sessionId) {
  const id = ++mid;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(Object.assign({ id, method, params }, sessionId ? { sessionId } : {})));
  });
}
async function attach(urlPart) {
  for (let i = 0; i < 30; i++) {
    const targets = await send('Target.getTargets');
    const t = (targets.targetInfos || []).find(t => t.url.includes(urlPart) && t.type === 'page');
    if (t) {
      const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      await send('Page.enable', {}, sessionId);
      return { sessionId, targetId: t.targetId, url: t.url };
    }
    await sleep(500);
  }
  throw new Error('target not found: ' + urlPart);
}
async function evalIn(sessionId, expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId);
  if (r.exceptionDetails) throw new Error('evaluate exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 160));
  return r.result && r.result.value;
}
async function clickAt(sessionId, x, y) {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, sessionId);
  }
}

async function evalInRaw(sessionId, expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails).slice(0, 120));
  return r.result && r.result.value;
}
// The MV3 service worker sleeps, so its target may never appear: discover the
// extension id by OPENING the popup page (the extension context exposes
// chrome.runtime.id). Only our unpacked extension is loaded.
async function newTab(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let info = null;
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${url || 'about:blank'}`, { method: 'PUT' });
      info = await res.json();
    } catch (_) {
      info = await send('Target.createTarget', { url: url || 'about:blank' });
    }
    if (info && info.id) {
      const { sessionId } = await send('Target.attachToTarget', { targetId: info.id, flatten: true });
      await send('Page.enable', {}, sessionId);
      await sleep(1500);
      const where = await evalInRaw(sessionId, `location.href.slice(0, 60)`).catch(() => 'unknown');
      const isTarget = url && url.startsWith('chrome-extension')
        ? where.includes('chrome-extension') : true;
      if (isTarget) return { sessionId, targetId: info.id };
      await send('Target.closeTarget', { targetId: info.id }).catch(() => {});
    }
    await sleep(2000);
  }
  throw new Error('newTab failed for ' + url);
}
// The unpacked extension's id is DETERMINISTIC: sha256(absolute path) mapped
// to a-p (crx_file::id_util). No discovery needed — the MV3 service worker
// sleeps (no target) and the Preferences flush lands late.
const extId = (function () {
  const crypto = require('node:crypto');
  const h = crypto.createHash('sha256').update(EXT).digest('hex').slice(0, 32);
  return Array.from(h).map(c => String.fromCharCode('a'.charCodeAt(0) + parseInt(c, 16))).join('');
})();
console.log('extension id (computed):', extId);
if (!extId) {
  const targets = await send('Target.getTargets');
  for (const t of targets.targetInfos) console.log('  target:', t.type, t.url.slice(0, 80));
  console.error('extension id not found'); process.exit(1);
}
console.log('extension id:', extId);
{
  const targets = await send('Target.getTargets');
  for (const t of targets.targetInfos) console.log('  target:', t.type, t.url.slice(0, 80));
}

// full parity with the Firefox core verification: same cases, same evidence
const CASES = [
  { id: 'CH1-regular-dom', page: 'pseudo-site.html', target: '#panel', click: 'grid',
    original: `(function () { var el = document.querySelector('#panel'); var cs = getComputedStyle(el);
      return { heading: el.querySelector('h3').textContent, after: getComputedStyle(el, '::after').content, radius: cs.borderRadius }; })()`,
    artifact: `(function () { var el = document.body.firstElementChild;
      return { tag: el.tagName.toLowerCase(), heading: el.querySelector('h3') ? el.querySelector('h3').textContent : null,
               after: getComputedStyle(el, '::after').content }; })()`,
    marker: /Pseudo-element panel/ },
  { id: 'CH2-overlay', page: 'overlay-site.html', target: '#realBtn', click: 'center',
    original: `(function () { var b = document.querySelector('#realBtn'); return { text: b.textContent.trim() }; })()`,
    artifact: `(function () { var el = document.body.firstElementChild;
      return { tag: el.tagName.toLowerCase(), text: el.textContent.trim().slice(0, 30) }; })()`,
    marker: /REAL-TARGET-KQ42/ },
  { id: 'CH3-child-select', page: 'child-site.html', target: '#beta', click: 'grid',
    original: `(function () { var el = document.querySelector('#beta');
      return { heading: el.querySelector('h4').textContent }; })()`,
    artifact: `(function () { var html = document.documentElement.outerHTML; var el = document.body.firstElementChild;
      return { heading: el.querySelector('h4') ? el.querySelector('h4').textContent : null,
               alphaLeak: /ALPHA-SIB/.test(html), gammaLeak: /GAMMA-SIB/.test(html) }; })()`,
    marker: /BETA-TARGET-88J2/ },
  { id: 'CH4-iframe-same-origin', page: 'iframe-host.html', target: 'iframe#sameOriginFrame', click: 'center',
    original: `(function () { var d = document.querySelector('iframe#sameOriginFrame').contentDocument;
      return { marker: d.getElementById('imark').textContent }; })()`,
    artifact: `(function () { var html = document.documentElement.outerHTML;
      return { marker: /INNER-RA709XA/.test(html) }; })()`,
    marker: /INNER-RA709XA/ },
  { id: 'CH5-iframe-srcdoc', page: 'iframe-host.html', target: 'iframe#srcdocFrame', click: 'center',
    original: `(function () { var d = document.querySelector('iframe#srcdocFrame').contentDocument;
      return { marker: d.getElementById('imark').textContent }; })()`,
    artifact: `(function () { var html = document.documentElement.outerHTML;
      return { marker: /INNER-RA709XA/.test(html) }; })()`,
    marker: /INNER-RA709XA/ },
  { id: 'CH6-spa-rerender', page: 'spa-site.html', target: '#view', click: 'grid',
    original: `(function () { var el = document.querySelector('#view') || document.querySelector('.view');
      return { heading: el.querySelector('h2').textContent, gen: document.getElementById('gen').textContent }; })()`,
    artifact: `(function () { var el = document.body.firstElementChild;
      return { heading: el.querySelector('h2') ? el.querySelector('h2').textContent : null }; })()`,
    marker: /SPA-TARGET-ZR19/ }
];

const popupTab = await newTab(`chrome-extension://${extId}/popup/index.html`);
const popupOk = await evalIn(popupTab.sessionId, `!!chrome.runtime`).catch(() => false);
if (!popupOk) { console.error('popup context never became available'); process.exit(1); }
console.log('popup context ready');
const siteTab = await newTab('about:blank');

for (const c of CASES) {
  console.log(`== ${c.id} ==`);
  try {
    await send('Page.navigate', { url: `${SITE}/${c.page}` }, siteTab.sessionId);
    await sleep(7000);
    const ready = await evalIn(siteTab.sessionId, `!!document.querySelector('${c.target}')`).catch(() => false);
    if (!ready) { record(`${c.id}:page`, 'FAIL', 'target not found'); continue; }

    // PRIMARY PATH: Select Component (job manager)
    const beforeJobs = await evalIn(popupTab.sessionId, `
      new Promise(r => chrome.runtime.sendMessage({ action: 'suidJobsList' }, j => r(JSON.stringify((j && j.jobs || []).map(x => x.operationId)))))`);
    const sel = await evalIn(popupTab.sessionId, `
      new Promise(r => chrome.runtime.sendMessage({ action: 'suidSelectComponent' }, r => JSON.stringify(r)))`);
    await sleep(1500);
    const active = await evalIn(siteTab.sessionId, `document.body.style.cursor === 'crosshair'`).catch(() => false);
    const box = await evalIn(siteTab.sessionId, `
      (function () {
        var el = document.querySelector('${c.target}');
        if (!el) return null;
        el.scrollIntoView({ block: 'center' });
        var r = el.getBoundingClientRect();
        var pt = null;
        if ('${c.click}' === 'grid') {
          for (var gy = 0.1; gy <= 0.95 && !pt; gy += 0.08) {
            for (var gx = 0.05; gx <= 0.95 && !pt; gx += 0.08) {
              var x = Math.round(r.x + r.width * gx), y = Math.round(r.y + r.height * gy);
              if (x < 1 || y < 1 || x > window.innerWidth - 2 || y > window.innerHeight - 2) continue;
              var hit = document.elementFromPoint(x, y);
              if (!hit) continue;
              var path = (hit.composedPath && hit.composedPath()) || [hit];
              if (path[0] === el) { pt = { x: x, y: y }; break; }
              if (!pt && path.indexOf(el) !== -1) pt = { x: x, y: y };
            }
          }
        }
        if (!pt) pt = { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
        return JSON.stringify(Object.assign({ w: Math.round(r.width), h: Math.round(r.height) }, pt));
      })()`).catch(e => null);
    if (!box) { record(`${c.id}:page`, 'FAIL', 'no box'); continue; }
    const b = JSON.parse(box);
    const originalState = await evalIn(siteTab.sessionId, c.original).catch(e => String(e).slice(0, 120));
    await clickAt(siteTab.sessionId, b.x, b.y);
    await sleep(9000);
    const jobRaw = await evalIn(popupTab.sessionId, `
      new Promise(r => chrome.runtime.sendMessage({ action: 'suidJobsList' }, j => r(JSON.stringify((j && j.jobs || []).slice(-1)))))`);
    const job = JSON.parse(jobRaw)[0] || {};
    const before = JSON.parse(beforeJobs);
    const isNew = before.indexOf(job.operationId) === -1;
    const artifactOk = job.result && job.result.html && c.marker.test(job.result.html);
    record(`${c.id}:job`, job.status === 'Completed' && isNew ? 'PASS' : 'FAIL',
      { status: job.status, newJob: isNew, tabId: job.sourceTabId, frameId: job.sourceFrameId,
        sourceUrl: job.sourceUrl, frameUrl: job.frameUrl || null, selected: job.componentName,
        markerInArtifact: !!artifactOk, originalState: originalState, error: job.error || null });

    if (job.result && job.result.html) {
      const file = join(EVIDENCE, c.id + '-artifact.html');
      writeFileSync(file, job.result.html);
      const fileTab = await newTab('about:blank');
      await send('Page.navigate', { url: 'file://' + file }, fileTab.sessionId);
      await sleep(4000);
      const st = await evalIn(fileTab.sessionId, c.artifact).catch(e => String(e).slice(0, 140));
      const leakOk = c.id !== 'CH3-child-select' || (st && !st.alphaLeak && !st.gammaLeak);
      record(`${c.id}:independent_execution`,
        st && artifactOk && leakOk ? 'PASS' : 'PARTIAL', st);
      await send('Target.closeTarget', { targetId: fileTab.targetId });
    } else {
      record(`${c.id}:independent_execution`, 'NOT PROVEN', 'no result html');
    }
  } catch (e) {
    record(`${c.id}:error`, 'FAIL', String(e).slice(0, 160));
  }
}

writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(results, null, 1));
proc.kill();
ws.close();
process.exit(0);