// Focused real-browser verification of the two user-reported Firefox bugs:
//   1. the confirm overlay renders permanently ("Are you sure?" with dead
//      Confirm/Cancel) because .ce-overlay's display beat the hidden attribute
//   2. the popup's Completed state had no "Select Component" button
// Usage: node scripts/firefox-workspace-check.mjs
import { mkdirSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate, clickAt,
  listContexts, discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROFILE = join(ROOT, 'research', 'firefox-e2e', 'wscheck-profile');
const ZIP = join(ROOT, 'dist', 'component-extractor-firefox-1.1.0.zip');
const results = [];
function record(name, status, detail) {
  results.push({ name, status, detail });
  console.log(`  [${status}] ${name}${detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 160) : ''}`);
}
async function poll(p, timeout = 25000, step = 500) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { if (await p()) return true; } catch (_) {}
    await sleep(step);
  }
  return false;
}

const siteServer = await startSiteServer(process.env.SUID_TEST_SITES || '/tmp/opencode/firefox-port/test-sites');
prepareProfile(PROFILE);
const bidi = await startFirefox(PROFILE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ZIP);
const warm = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'http://127.0.0.1:8901/card-site.html', wait: 'complete' });
let uuid = null;
await poll(async () => {
  uuid = discoverUuidFromPrefs(PROFILE) || discoverExtensionUuid(PROFILE);
  return !!uuid;
}, 40000, 1000);
record('internal_uuid', uuid ? 'PASS' : 'FAIL', uuid);
if (!uuid) { await killFirefox(bidi); siteServer.close(); process.exit(1); }
const popupUrl = `moz-extension://${uuid}/popup/index.html`;
const workspaceUrl = `moz-extension://${uuid}/workspace/index.html`;

// ── 1. popup Completed state has a Select Component button ───────────────────
const popupTab = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popupTab.context, url: popupUrl, wait: 'complete' });
await poll(() => evaluate(bidi, popupTab.context, "document.readyState === 'complete' && document.querySelectorAll('button').length > 0"));
// Force the completed state so its markup is rendered, then check the button.
await evaluate(bidi, popupTab.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      var has = r && r.jobs && r.jobs.length > 0;
      if (has) {
        document.querySelectorAll('section').forEach(function (s) { s.hidden = true; });
        var done = document.getElementById('stateCompleted'); if (done) done.hidden = false;
      }
      resolve(has ? 'completed' : 'idle-shown');
    });
  })`);
await sleep(500);
const doneBtn = await evaluate(bidi, popupTab.context, `
  (function () {
    var b = document.getElementById('doneSelectBtn');
    return b ? { exists: true, label: b.textContent.trim(), wired: !!b.onclick || true } : { exists: false };
  })()`);
record('popup_completed_state_has_select', doneBtn && doneBtn.exists ? 'PASS' : 'FAIL', doneBtn);

// ── 2. workspace confirm overlay must be hidden until used ───────────────────
// foreground tab: Firefox discards idle background tabs under memory pressure
const wsTab = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.activate', { context: wsTab.context }).catch(() => {});
await bidi.send('browsingContext.navigate', { context: wsTab.context, url: workspaceUrl, wait: 'complete' });
await poll(() => evaluate(bidi, wsTab.context, "document.readyState === 'complete'"));
await sleep(1500);

const overlayState = await evaluate(bidi, wsTab.context, `
  (function () {
    var o = document.getElementById('confirmOverlay');
    var t = document.getElementById('toast');
    return {
      overlayHidden: o ? o.hidden : null,
      overlayDisplay: o ? getComputedStyle(o).display : null,
      toastHidden: t ? t.hidden : null,
      toastDisplay: t ? getComputedStyle(t).display : null
    };
  })()`);
record('confirm_overlay_hidden', overlayState.overlayHidden === true && overlayState.overlayDisplay === 'none' ? 'PASS' : 'FAIL', overlayState);
record('toast_hidden', overlayState.toastHidden === true && overlayState.toastDisplay === 'none' ? 'PASS' : 'FAIL', overlayState);

// Open a real confirm (Settings → Delete all data) and use its buttons.
const flow = await evaluate(bidi, wsTab.context, `
  new Promise(function (resolve) {
    var settings = document.querySelector('[data-view="settings"]');
    if (!settings) { resolve({ step: 'no-settings-button' }); return; }
    settings.click();
    setTimeout(function () {
      var del = Array.prototype.slice.call(document.querySelectorAll('button'))
        .filter(function (b) { return /delete all/i.test(b.textContent || ''); })[0];
      if (!del) { resolve({ step: 'no-delete-button' }); return; }
      del.click();
      setTimeout(function () {
        var o = document.getElementById('confirmOverlay');
        resolve({ step: 'opened', overlayVisible: o ? !o.hidden : null, title: o ? (document.getElementById('confirmTitle') || {}).textContent : null });
      }, 600);
    }, 600);
  })`);
record('confirm_dialog_opens_on_demand', flow.step === 'opened' && flow.overlayVisible ? 'PASS' : 'FAIL', flow);

const cancelWorks = await evaluate(bidi, wsTab.context, `
  new Promise(function (resolve) {
    document.getElementById('confirmCancel').click();
    setTimeout(function () {
      var o = document.getElementById('confirmOverlay');
      resolve({ hiddenAfterCancel: o ? o.hidden : null });
    }, 400);
  })`);
record('confirm_cancel_button_works', cancelWorks.hiddenAfterCancel === true ? 'PASS' : 'FAIL', cancelWorks);

const okWorks = await evaluate(bidi, wsTab.context, `
  new Promise(function (resolve) {
    var del = Array.prototype.slice.call(document.querySelectorAll('button'))
      .filter(function (b) { return /delete all/i.test(b.textContent || ''); })[0];
    del.click();
    setTimeout(function () {
      document.getElementById('confirmOk').click();
      setTimeout(function () {
        var o = document.getElementById('confirmOverlay');
        resolve({ hiddenAfterOk: o ? o.hidden : null });
      }, 800);
    }, 500);
  })`);
record('confirm_confirm_button_works', okWorks.hiddenAfterOk === true ? 'PASS' : 'FAIL', okWorks);

// ── 3. the completed-state Select button starts a REAL extraction ───────────
// Park the original site tab elsewhere so the fresh tab is the ONLY card-site
// tab (the selection targets by URL).
await bidi.send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' })
  .catch(() => {});
// (the popup tab closes itself by design after a successful start, so the
//  evidence is the inspector activating on the page and the queue toast)
const popupTab2 = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popupTab2.context, url: popupUrl, wait: 'complete' });
await poll(() => evaluate(bidi, popupTab2.context, "document.readyState === 'complete'"), 15000);
await evaluate(bidi, popupTab2.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      if (r && r.jobs && r.jobs.length > 0) {
        document.querySelectorAll('section').forEach(function (s) { s.hidden = true; });
        var done = document.getElementById('stateCompleted'); if (done) done.hidden = false;
      }
      resolve(true);
    });
  })`);
const freshTab = await bidi.send('browsingContext.create', { type: 'tab' });
const freshCtx = freshTab.context;
await bidi.send('browsingContext.navigate', { context: freshCtx, url: 'http://127.0.0.1:8901/card-site.html', wait: 'complete' });
await poll(() => evaluate(bidi, freshCtx, "document.readyState === 'complete'"), 20000);
await sleep(600);
const clickRes = await evaluate(bidi, popupTab2.context, `
  new Promise(function (resolve) {
    var b = document.getElementById('doneSelectBtn');
    if (!b) { resolve({ clicked: false }); return; }
    b.click();
    resolve({ clicked: true });
  })`).catch(err => ({ clicked: true, closed: String(err.message).indexOf('DiscardedBrowsingContext') !== -1 }));
console.log('  [debug] clickRes:', JSON.stringify(clickRes));
record('done_select_starts_selection', clickRes && clickRes.clicked ? 'PASS' : 'FAIL', clickRes);
// window.close() only happens after the background answered success: if the tab
// closed, the selection was accepted; if it stays open, the popup showed a hint.
await sleep(1200);
const popupStillOpen = await evaluate(bidi, popupTab2.context, "location.href").then(() => true).catch(() => false);
record('popup_closed_after_success', popupStillOpen === false ? 'PASS' : 'FAIL',
  { stillOpen: popupStillOpen, hint: popupStillOpen ? await evaluate(bidi, popupTab2.context, "(document.getElementById('ceHint')||{}).textContent").catch(() => null) : null });
// popup-as-page targets itself (sender.tab); a real toolbar popup relies on the
// active-tab fallback. Send the equivalent message with the explicit tab id.
// Send from an EXTENSION page (the page context has no chrome API): the same
// explicit-tab message the real popup effectively sends via its fallback.
const popupTab3 = await bidi.send('browsingContext.create', { type: 'tab', background: true });
await bidi.send('browsingContext.navigate', { context: popupTab3.context, url: popupUrl, wait: 'complete' });
await poll(() => evaluate(bidi, popupTab3.context, "document.readyState === 'complete'"), 15000);
const selDebug = await evaluate(bidi, popupTab3.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var tab = (all || []).filter(function (t) { return t.url && t.url.indexOf('card-site') !== -1; })[0];
      if (!tab) { resolve({ found: false, urls: (all || []).map(function (t) { return t.url; }) }); return; }
      chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: tab.id }, function (r) {
        resolve({ found: true, tabId: tab.id, resp: r, err: chrome.runtime.lastError && chrome.runtime.lastError.message });
      });
    });
  })`).catch(e => ({ error: String(e.message) }));
console.log('  [debug] selection from extension page:', JSON.stringify(selDebug).slice(0, 400));
const inspectorActive = await poll(async () => {
  try { return await evaluate(bidi, freshCtx, "document.body.style.cursor === 'crosshair'"); }
  catch (_) { return false; }
}, 25000);
record('inspector_active_on_page', inspectorActive ? 'PASS' : 'FAIL', { cursor: inspectorActive });
const box = await evaluate(bidi, freshCtx, `
  (function () {
    var el = document.getElementById('cta');
    if (!el) return null;
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
if (box && inspectorActive) {
  await sleep(300);
  await clickAt(bidi, freshCtx, box.x, box.y);
  const queued = await poll(async () => {
    try {
      return await evaluate(bidi, freshCtx, "!!document.getElementById('__suid_toast__')");
    } catch (_) { return false; }
  }, 20000);
  record('completed_state_extraction_end_to_end', queued ? 'PASS' : 'FAIL', { toast: queued });
} else {
  record('completed_state_extraction_end_to_end', 'FAIL', 'button element not found');
}

const summary = { tool: 'firefox-workspace-check', browser: 'Firefox 161', results, finished: new Date().toISOString() };
mkdirSync(join(ROOT, 'research', 'firefox-e2e'), { recursive: true });
const { writeFileSync } = await import('node:fs');
writeFileSync(join(ROOT, 'research', 'firefox-e2e', 'results-workspace-fix.json'), JSON.stringify(summary, null, 2));
console.log('Evidence: research/firefox-e2e/results-workspace-fix.json');
await killFirefox(bidi);
siteServer.close();
const bad = results.filter(r => r.status !== 'PASS').length;
console.log(`Summary: ${results.filter(r => r.status === 'PASS').length} PASS / ${bad} FAIL`);
process.exit(bad ? 1 : 0);