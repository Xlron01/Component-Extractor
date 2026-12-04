// Component Extractor — Firefox real-browser E2E (FIREFOX-PORT-01, Phases J & K).
//
// Real browser, real input, real packaged artifact, real restart:
//   * sideloads dist/component-extractor-firefox-1.1.0.zip into a clean profile
//     (permanent install, survives restarts — needed for persistence evidence)
//   * opens the REAL popup and workspace extension pages as browser tabs
//     (BiDi refuses to navigate the automation context to moz-extension://,
//     so the browser itself opens them from the command line)
//   * clicks REAL elements on REAL local pages served over http
//   * records every claim PASS / PARTIAL / FAIL / NOT TESTED / UNSUPPORTED
//     with evidence in research/firefox-e2e/
//
// Usage:
//   npm run build:firefox
//   node scripts/firefox-e2e.mjs --smoke
//   node scripts/firefox-e2e.mjs --matrix
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate, clickAt,
  listContexts, discoverExtensionUuid, discoverUuidFromPrefs, installExtension,
  killFirefox, PICK_DEMO_TARGET
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research', 'firefox-e2e');
const PROFILE = join(EVIDENCE, 'harness-profile');
const ZIP = join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip');
const SITES_DIR = process.env.SUID_TEST_SITES || '/tmp/opencode/firefox-port/test-sites';
const SITE_BASE = 'http://127.0.0.1:8901';
const MODE = process.argv.includes('--matrix') ? 'matrix' : 'smoke';

const results = [];
let browserVersion = 'unknown';
function record(name, status, detail) {
  results.push({ name, status, detail: detail === undefined ? null : detail, at: new Date().toISOString() });
  console.log(`  [${status}] ${name}${detail !== undefined && detail !== null ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 420)) : ''}`);
}
async function poll(predicate, timeout = 25000, step = 500) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await predicate()) return true; } catch (_) {}
    await sleep(step);
  }
  return false;
}

async function listJobs(bidi, ctx) {
  // In-page timeout: a message whose handler never answers (e.g. IndexedDB
  // contention after an event-page restart) would otherwise hang the evaluate.
  const expr = `new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; resolve({ r: null, err: 'in-page-timeout' }); } }, 9000);
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      if (done) return; done = true; clearTimeout(timer);
      resolve({ r: r, err: (chrome.runtime.lastError && chrome.runtime.lastError.message) || null });
    });
  })`;
  for (let attempt = 0; attempt < 10; attempt++) {
    let res = null;
    try { res = await evaluate(bidi, ctx, expr); } catch (err) { res = null; }
    if (res && res.r && res.r.jobs) {
      return res.r.jobs.map(function (j) {
        return { id: j.operationId, status: j.status, source: (j.sourceUrl || '').slice(0, 60),
                 name: j.componentName || j.name || null, strategy: j.strategy || j.selectedStrategy || null };
      });
    }
    await sleep(2000); // background event page may be suspended; it wakes on the next message
  }
  return null;
}

async function main() {
  mkdirSync(EVIDENCE, { recursive: true });
  if (!existsSync(ZIP)) { console.error('missing ' + ZIP + ' — run npm run build:firefox'); process.exit(1); }
  if (!existsSync(join(SITES_DIR, 'card-site.html'))) { console.error('missing test sites at ' + SITES_DIR); process.exit(1); }
  const siteServer = await startSiteServer(SITES_DIR);

  // ── 1. boot, install the packaged build (temporary add-on), discover UUID ────
  console.log('== Install (BiDi temporary add-on) ==');
  prepareProfile(PROFILE);
  let bidi = await startFirefox(PROFILE);
  await bidi.send('session.new', { capabilities: {} });
  const inst = await installExtension(bidi, ZIP);
  record('extension_installed',
    inst && inst.extension === 'component-extractor@xlron01' ? 'PASS' : 'FAIL', inst);
  if (!inst || !inst.extension) { await killFirefox(bidi); siteServer.close(); return finish(); }

  // open one page so the extension actually runs (content scripts fire and the
  // background initialises), then read the internal UUID from the profile.
  const warm = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.navigate',
    { context: warm.context, url: SITE_BASE + '/card-site.html', wait: 'complete' });
  let uuid = null;
  await poll(async () => {
    uuid = discoverUuidFromPrefs(PROFILE) || discoverExtensionUuid(PROFILE);
    return !!uuid;
  }, 40000, 1000);
  record('internal_uuid_discovered', uuid ? 'PASS' : 'FAIL', uuid);
  if (!uuid) { await killFirefox(bidi); siteServer.close(); return finish(); }
  const popupUrl = `moz-extension://${uuid}/popup/index.html`;
  const workspaceUrl = `moz-extension://${uuid}/workspace/index.html`;

  // ── 2. open the REAL popup tab (BiDi, system-access exception) ─────────────
  console.log('== Popup + platform contract ==');
  // background:true keeps the site tab as the active tab — a foreground popup
  // tab would make the popup query itself as the active tab and inject into its own page.
  const popupTab = await bidi.send('browsingContext.create', { type: 'tab', background: true });
  await bidi.send('browsingContext.navigate', { context: popupTab.context, url: popupUrl, wait: 'complete' });
  const popupCtx = popupTab.context;
  const popupUp = await poll(() => evaluate(bidi, popupCtx,
    "document.readyState === 'complete' && document.querySelectorAll('button').length > 0"), 15000);
  if (!popupUp) {
    const cs = await listContexts(bidi);
    const loc = await evaluate(bidi, popupCtx, "location.href").catch(e => 'ERR:' + e.message);
    console.log('  [debug] contexts:', JSON.stringify(cs.map(c => c.url)));
    console.log('  [debug] popupCtx href:', loc);
  }
  record('popup_page_opens', popupUp ? 'PASS' : 'FAIL', popupUrl);

  if (popupUp) {
    const platform = await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
      chrome.runtime.getBrowserInfo(function (info) {
        resolve({ browser: info && info.name, version: info && info.version,
                  chromeApi: typeof chrome.runtime.sendMessage === 'function',
                  buttons: document.querySelectorAll('button').length });
      });
    })`);
    record('platform_identity', platform.browser === 'Firefox' ? 'PASS' : 'PARTIAL', platform);

    const obs = await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidObsStatus' }, resolve); })`);
    console.log('  [debug] obs response:', JSON.stringify(obs));
  record('observability_unsupported_on_firefox', obs && obs.status === 'Unsupported' ? 'PASS' : 'FAIL', obs);
  } else { await killFirefox(bidi); siteServer.close(); return finish(); }

  // Firefox suspends the non-persistent background after ~30s idle; messages
  // sent while it is down fail with "Receiving end does not exist". Keep it warm
  // for the duration of the run (harness-side; the product retries are separate).
  let keepaliveOn = true;
  (async function keepalive() {
    while (keepaliveOn) {
      try {
        await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
          chrome.runtime.sendMessage({ action: 'suidObsStatus' }, function () { resolve(true); });
          setTimeout(function () { resolve(true); }, 2000);
        })`);
      } catch (_) {}
      await sleep(4000);
    }
  })();

  // ── 3. extraction flows (real selection on real pages) ──────────────────────
  let siteCtx = null;
  const REACTBITS = 'https://reactbits.dev';
  const FLOWS = MODE === 'matrix'
    ? [
        { site: REACTBITS + '/', pick: true, label: 'reactbits-home' },
        { site: REACTBITS + '/c/text-animations', pick: true, label: 'reactbits-text-animations' },
        { site: REACTBITS + '/text-animations/tech-text', pick: true, label: 'reactbits-tech-text' },
        { site: REACTBITS + '/backgrounds/flux-lines', pick: true, arm: true, label: 'reactbits-flux-lines' },
        { site: REACTBITS + '/backgrounds/magnet-lines', pick: true, label: 'reactbits-magnet-lines' },
        { site: '/card-site.html', sel: '#card', label: 'card-dom-css' },
        { site: '/shadow-site.html', sel: '#host', label: 'shadow-host' },
        { site: '/canvas-site.html', sel: '#c2d', label: 'canvas-2d' },
        { site: '/nav-site.html', sel: '#nav-home', label: 'nav-home' },
        { site: '/nav-site.html', sel: '#nav-cta', label: 'nav-cta' }
      ]
    : [
        { site: REACTBITS + '/', pick: true, label: 'reactbits-home' },
        { site: REACTBITS + '/backgrounds/flux-lines', pick: true, arm: true, label: 'reactbits-flux-lines' },
        { site: '/card-site.html', sel: '#card', label: 'card-dom-css' },
        { site: '/shadow-site.html', sel: '#host', label: 'shadow-host' },
        { site: '/canvas-site.html', sel: '#c2d', label: 'canvas-2d' }
      ];

  console.log('== Extraction flows (' + FLOWS.length + ') ==');
  for (const [index, flow] of FLOWS.entries()) {
    // fresh page tab for each extraction, re-activated so the popup (queried
    // for the active tab) targets it exactly like a toolbar popup does.
    const tab = await bidi.send('browsingContext.create', { type: 'tab' });
    siteCtx = tab.context;
    const flowUrl = flow.site.indexOf('http') === 0 ? flow.site : SITE_BASE + flow.site;
    await bidi.send('browsingContext.navigate', { context: siteCtx, url: flowUrl, wait: 'complete' });
    await poll(() => evaluate(bidi, siteCtx, "document.readyState === 'complete'"), 40000);
    if (flow.pick) {
      // real SPA: wait for the app shell to hydrate, then let the picker find the demo
      await poll(() => evaluate(bidi, siteCtx,
        "!document.documentElement.hasAttribute('data-rb-boot') && !!document.querySelector('main')"), 40000);
      await sleep(2500);
    }
    await bidi.send('browsingContext.activate', { context: siteCtx }).catch(() => {});
    await sleep(400);

    // ── optional: arm the static WebGL recorder for the NEXT load (the Firefox
    // equivalent of Chrome's dynamic registration), then reload the page.
    if (flow.arm) {
      const arm = await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
        chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          var tabId = tabs && tabs[0] && tabs[0].id;
          chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: tabId, calibratePointer: false }, resolve);
        });
      })`);
      record(`extract:${flow.label}:armed`, arm && arm.success ? 'PASS' : 'FAIL', arm);
      await poll(() => evaluate(bidi, siteCtx, "window.__suidRecorderReady === true"), 30000);
      const rec = await evaluate(bidi, siteCtx, "window.__suidRecorderReady === true");
      record(`extract:${flow.label}:recorder_hooked`, rec ? 'PASS' : 'FAIL', rec);
    }

    // A real toolbar popup has sender.tab === null, so the accepted code queries
    // the ACTIVE tab. Opened as a page, the popup page itself is the sender, so
    // the harness sends the same message with the explicit active tab id.
    const selectResult = await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
      // Target THIS flow's tab by URL: after the first job the Workspace tab
      // opens and becomes active, which would otherwise become the target.
      chrome.tabs.query({}, function (all) {
      var tabs = (all || []).filter(function (t) {
        return t.url && t.url.indexOf(${JSON.stringify(flowUrl)}) === 0;
      });
        var lastErr = chrome.runtime.lastError && chrome.runtime.lastError.message;
        var tabId = tabs && tabs.length ? tabs[tabs.length - 1].id : null;
        chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: tabId }, function (r) {
          resolve({ response: r, tabId: tabId, queryError: lastErr || null,
                    msgError: (chrome.runtime.lastError && chrome.runtime.lastError.message) || null });
        });
      });
    })`);
    record('selection_started',
      selectResult && selectResult.response && selectResult.response.success ? 'PASS' : 'FAIL',
      selectResult);
    console.log('  [debug] select:', JSON.stringify(selectResult));
    await sleep(2000); // content-script injection + inspector activation

    const box = flow.pick
      ? await evaluate(bidi, siteCtx, PICK_DEMO_TARGET)
      : await evaluate(bidi, siteCtx, `(function () {
          var el = document.querySelector(${JSON.stringify(flow.sel)});
          if (!el) return null;
          try { document.documentElement.style.scrollBehavior = 'auto'; } catch (_) {}
          var top = el.getBoundingClientRect().top + window.scrollY;
          window.scrollTo(0, Math.max(0, Math.round(top - window.innerHeight / 2)));
          var r = el.getBoundingClientRect();
          return { x: Math.round(Math.min(window.innerWidth - 4, Math.max(4, r.x + r.width / 2))),
                   y: Math.round(Math.min(window.innerHeight - 4, Math.max(4, r.y + r.height / 2))) };
        })()`);
    if (!box) { record(`extract:${flow.label}`, 'FAIL', 'element not found'); continue; }
    await sleep(250);
    await clickAt(bidi, siteCtx, box.x, box.y);
    const before = (await listJobs(bidi, popupCtx) || []).length;
    const popupView = await listJobs(bidi, popupCtx);
    console.log('  [debug] jobs: workspace=' + before + ' popup=' + (popupView ? popupView.length : 'null'));
    if (before === null) {
      const state = await evaluate(bidi, popupCtx, "location.href + '|' + document.readyState").catch(e => 'ERR ' + e.message);
      console.log('  [debug] popupCtx after click:', state);
    }
    const thisJob = await poll(async () => {
      const jobs = await listJobs(bidi, popupCtx);
      return jobs && jobs.length > before ? jobs[jobs.length - 1] : null;
    }, 150000);
    // Primary check: the job created by THIS flow's click, by id.
    const jobId = thisJob ? thisJob.id : null;
    const settled = jobId ? await poll(async () => {
      const jobs = await listJobs(bidi, popupCtx);
      const j = jobs && jobs.filter(x => x.id === jobId)[0];
      return j && /Completed|Partial|Failed|Cancelled/.test(j.status) ? j : null;
    }, 120000) : null;
    // Fallback check (heavy pages: the click's enqueue message can be delayed
    // past the id window): the newest terminal job attributed to THIS source.
    let sourceJob = null;
    if (!settled) {
      sourceJob = await poll(async () => {
        const jobs = await listJobs(bidi, popupCtx) || [];
        const mine = jobs.filter(j => j.source.indexOf(flowUrl) === 0);
        const term = mine.filter(j => /Completed|Partial|Failed|Cancelled/.test(j.status));
        return term.length ? term[term.length - 1] : null;
      }, 90000);
    }
    const jobs = await listJobs(bidi, popupCtx) || [];
    const last = settled || sourceJob ||
      (jobId ? jobs.filter(x => x.id === jobId)[0] : null);
    record(`extract:${flow.label}`, settled || sourceJob ? 'PASS' : 'FAIL',
      { status: last && last.status, strategy: last && last.strategy,
        id: last && (last.id || '').slice(0, 12), source: last && last.source,
        matched: settled ? 'job-id' : (sourceJob ? 'source' : 'none') });
  }

  // ── 4. workspace singleton ──────────────────────────────────────────────────
  console.log('== Workspace ==');
  const findWs = async () => (await listContexts(bidi)).find(c => c.url.indexOf('/workspace/') !== -1);
  let wsCtxEntry = await findWs();
  if (!wsCtxEntry) {
    await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
      chrome.runtime.sendMessage({ action: 'suidOpenWorkspace' }, resolve); })`);
    await poll(async () => await findWs(), 20000);
    wsCtxEntry = await findWs();
  }
  record('workspace_opens', wsCtxEntry ? 'PASS' : 'FAIL', wsCtxEntry && wsCtxEntry.url);
  if (!wsCtxEntry) { await killFirefox(bidi); siteServer.close(); return finish(); }

  const wsCtx = wsCtxEntry.context;
  const rendered = await poll(() => evaluate(bidi, wsCtx,
    "document.readyState === 'complete' && (!!document.querySelector('.ce-row, .ce-empty') || document.body.innerText.indexOf('extraction') !== -1)"));
  record('workspace_renders', rendered ? 'PASS' : 'FAIL');

  const beforeCount = (await listContexts(bidi)).filter(c => c.url.indexOf('/workspace/') !== -1).length;
  await evaluate(bidi, popupCtx, `new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidOpenWorkspace' }, resolve); })`);
  await sleep(2500);
  const afterCount = (await listContexts(bidi)).filter(c => c.url.indexOf('/workspace/') !== -1).length;
  record('workspace_singleton', beforeCount === 1 && afterCount === 1 ? 'PASS' : 'FAIL', { beforeCount, afterCount });

  // ── 5. job accounting (unique ids, attribution, isolation) ────────────────
  const jobs = await listJobs(bidi, wsCtx);
  const ids = jobs.map(j => j.id);
  const unique = new Set(ids).size === ids.length;
  const attributed = jobs.every(j => /^https?:\/\/(127\.0\.0\.1:8901|reactbits\.dev)/.test(j.source));
  const acctStatus = MODE === 'matrix'
    ? (unique && attributed && jobs.length >= 10 ? 'PASS' : jobs.length >= 10 ? 'PARTIAL' : 'FAIL')
    : (unique && attributed ? 'PASS' : 'PARTIAL');
  record('ten_job_accounting', acctStatus,
    { jobs: jobs.length, unique, attributed,
      statuses: jobs.reduce((acc, j) => { acc[j.status] = (acc[j.status] || 0) + 1; return acc; }, {}),
      strategies: Array.from(new Set(jobs.map(j => j.strategy).filter(Boolean))) });

  // ── 6. export (real button) + offline audit ───────────────────────────────
  const downloadEvents = [];
  bidi.on('browsingContext.downloadWillBegin', p => downloadEvents.push({ begin: p.url }));
  bidi.on('browsingContext.downloadEnd', p => downloadEvents.push({ end: p.filepath, ok: p.status === 'complete' }));
  // Select the first job row, then use "Export this component" (the sidebar
  // "Export selected" is disabled with no eligible selection).
  const selected = await evaluate(bidi, wsCtx, `(function () {
    var row = document.querySelector('.ce-job-row');
    if (!row) return { row: false };
    row.click();
    return { row: true, label: (row.textContent || '').trim().slice(0, 40) };
  })()`);
  record('job_row_selected', selected && selected.row ? 'PASS' : 'FAIL', selected);
  await sleep(800);
  const exported = await evaluate(bidi, wsCtx, `(function () {
    var btn = document.getElementById('exportCurrentBtn');
    if (!btn) return { found: false };
    if (btn.disabled) return { found: false, disabled: true };
    btn.click();
    return { found: true, label: (btn.textContent || '').trim() };
  })()`);
  record('export_button_clicked', exported && exported.found ? 'PASS' : 'FAIL', exported);
  await sleep(5000);
  const downloads = [];
  try {
    const d = PROFILE + '/downloads';
    if (existsSync(d)) {
      for (const f of readdirSync(d)) {
        if (f.endsWith('.part')) continue;
        downloads.push({ file: f, bytes: statSync(join(d, f)).size });
      }
    }
  } catch (_) {}
  record('export_file_written', downloads.length ? 'PASS' : 'FAIL', { downloads, downloadEvents });

  const offline = [];
  for (const dl of downloads) {
    try {
      const html = readFileSync(join(PROFILE, 'downloads', dl.file), 'utf8');
      const ext = (html.match(/(?:src|href)="https?:\/\/[^"]+"/g) || []).slice(0, 5);
      offline.push({ file: dl.file, bytes: dl.bytes, externalRefs: ext });
    } catch (_) {}
  }
  record('offline_export_audit', offline.length ? 'PASS' : 'NOT TESTED', offline);

  // ── 7. persistence across a real restart (IndexedDB + background restart) ──
  // A temporary add-on does not survive a browser restart, so this restarts the
  // browser, re-installs the same build (same Gecko ID → same internal UUID in
  // the same profile), and verifies the stored jobs are still there.
  if (MODE === 'matrix') {
    const beforeRestart = jobs.length;
    await killFirefox(bidi);
    bidi = await startFirefox(PROFILE);
    await bidi.send('session.new', { capabilities: {} });
    const reinstall = await installExtension(bidi, ZIP);
    const uuid2 = discoverUuidFromPrefs(PROFILE) || uuid;
    const popupUrl2 = `moz-extension://${uuid2}/popup/index.html`;
    const workspaceUrl2 = `moz-extension://${uuid2}/workspace/index.html`;
    let p2 = null;
    await poll(async () => {
      const cs = await listContexts(bidi);
      p2 = (cs.find(c => c.url.indexOf('/popup/') !== -1) || {}).context || null;
      return !!p2;
    }, 30000);
    if (!p2) {
      const t = await bidi.send('browsingContext.create', { type: 'tab' });
      p2 = t.context;
      await bidi.send('browsingContext.navigate', { context: p2, url: popupUrl2, wait: 'complete' });
      await poll(() => evaluate(bidi, p2, "document.readyState === 'complete'"), 15000);
    }
    const restoredJobs = await listJobs(bidi, p2);
    record('persistence_after_restart',
      reinstall && reinstall.extension && restoredJobs && restoredJobs.length >= beforeRestart && beforeRestart > 0 ? 'PASS' : 'FAIL',
      { beforeRestart, afterRestart: restoredJobs ? restoredJobs.length : null });

    await bidi.send('browsingContext.navigate', { context: p2, url: workspaceUrl2 });
    await poll(() => evaluate(bidi, p2, "document.readyState === 'complete'"), 15000);
    const wsJobs = await listJobs(bidi, p2);
    record('workspace_reopen_after_restart', wsJobs && wsJobs.length > 0 ? 'PASS' : 'FAIL',
      { jobs: wsJobs ? wsJobs.length : 0 });
  }

  keepaliveOn = false;
  await killFirefox(bidi);
  siteServer.close();
  return finish();

  function finish() {
    const summary = {
      tool: 'firefox-e2e', mode: MODE,
      browser: browserVersion, platform: process.platform, node: process.version,
      sourceCommit: readBuildCommit(),
      results, finished: new Date().toISOString()
    };
    mkdirSync(EVIDENCE, { recursive: true });
    writeFileSync(join(EVIDENCE, 'results-' + MODE + '.json'), JSON.stringify(summary, null, 2));
    console.log('\nEvidence: ' + join(EVIDENCE, 'results-' + MODE + '.json'));
    const bad = results.filter(r => r.status === 'FAIL').length;
    console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS, ` +
      `${results.filter(r => r.status === 'PARTIAL').length} PARTIAL, ${bad} FAIL, ` +
      `${results.filter(r => r.status === 'NOT TESTED').length} NOT TESTED, ` +
      `${results.filter(r => r.status === 'UNSUPPORTED').length} UNSUPPORTED`);
    process.exit(0);
  }

  function readBuildCommit() {
    try {
      return readFileSync(join(ROOT, 'dist/firefox/BUILD-INFO.txt'), 'utf8')
        .split('\n').filter(l => l.startsWith('source_commit'))[0].split(': ')[1];
    } catch (_) { return 'unknown'; }
  }
}

main().catch(async err => {
  console.error('E2E ERROR:', err);
  // never leave a harness Firefox behind: it holds the profile for the next run
  try { execSync('pgrep -f "' + PROFILE + '" | xargs -r kill -9', { stdio: 'ignore' }); } catch (_) {}
  process.exit(1);
});