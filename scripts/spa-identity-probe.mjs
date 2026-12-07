// SPA-IDENTITY-ANALYSIS probe: on the real Horizon Bloom page, capture the
// target's node identity / ancestry / selector path / geometry at click time,
// let the SPA re-render, then measure exactly what changed and whether a
// selector+geometry re-resolution would be unambiguous and safe.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/spa-identity');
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
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://pro.reactbits.dev/docs/components/horizon-bloom', wait: 'complete' });
await sleep(9000);
const tabId = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.tabs.query({}, function (all) {
      var ts = (all || []).filter(function (x) { return x.url && x.url.indexOf('horizon-bloom') !== -1; });
      resolve(ts.length ? ts[ts.length - 1].id : null);
    });
  })`);

// capture the target's identity snapshot AND tag the live node
const snap = await evaluate(bidi, site.context, `
  (function () {
    var el = document.querySelector('h1');
    el.__suidProbeIdentity = 'ORIGINAL-NODE';
    var path = [];
    var n = el;
    while (n && n !== document.body) {
      var seg = n.tagName.toLowerCase();
      if (n.id) seg += '#' + n.id;
      if (typeof n.className === 'string' && n.className.trim()) {
        seg += '.' + n.className.trim().split(/\\s+/).slice(0, 4).join('.');
      }
      var idx = 1, s = n;
      while ((s = s.previousElementSibling)) idx++;
      seg += ':nth-child(' + idx + ')';
      path.unshift(seg);
      n = n.parentElement;
    }
    var r = el.getBoundingClientRect();
    return JSON.stringify({
      selectorPath: path.join(' > '),
      text: el.textContent.trim().slice(0, 30),
      geometry: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      ancestry: path.length
    });
  })()`);
console.log('BEFORE CLICK:', snap);
const before = JSON.parse(snap);

// start selection + click (the real flow)
await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidSelectComponent', tabId: ${JSON.stringify(tabId)} }, resolve);
  })`);
await sleep(2500);
await bidi.send('input.performActions', {
  context: site.context,
  actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
    actions: [{ type: 'pointerMove', x: before.geometry.x + Math.round(before.geometry.w / 2),
               y: before.geometry.y + Math.round(before.geometry.h / 2), duration: 150 },
              { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }]
});
// wait through the SPA re-render window
await sleep(6000);

// measure what changed
const after = await evaluate(bidi, site.context, `
  (function () {
    var out = {};
    // 1. does the ORIGINAL node still exist (tagged)?
    var tagged = null;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
    while (walker.nextNode()) { if (walker.currentNode.__suidProbeIdentity === 'ORIGINAL-NODE') { tagged = walker.currentNode; break; } }
    out.originalNodeStillExists = !!tagged;
    // 2. the extension's own marker: where is it?
    out.extensionMarkerPresent = !!document.querySelector('[data-suid-target-id]');
    // 3. the new h1: identity + selector + geometry
    var el = document.querySelector('h1');
    if (el) {
      var path = [];
      var n = el;
      while (n && n !== document.body) {
        var seg = n.tagName.toLowerCase();
        if (n.id) seg += '#' + n.id;
        if (typeof n.className === 'string' && n.className.trim()) {
          seg += '.' + n.className.trim().split(/\\s+/).slice(0, 4).join('.');
        }
        var idx = 1, s = n;
        while ((s = s.previousElementSibling)) idx++;
        seg += ':nth-child(' + idx + ')';
        path.unshift(seg);
        n = n.parentElement;
      }
      var r = el.getBoundingClientRect();
      out.newNode = { selectorPath: path.join(' > '), text: el.textContent.trim().slice(0, 30),
        geometry: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
    }
    // 4. how many elements match the OLD selector path now?
    var old = ${JSON.stringify(before.selectorPath)};
    try { out.oldSelectorMatches = document.querySelectorAll(old).length; }
    catch (e) { out.oldSelectorMatches = 'invalid: ' + String(e).slice(0, 60); }
    return out;
  })()`);
console.log('AFTER RE-RENDER:', JSON.stringify(after, null, 1));

// the job's verdict
await sleep(4000);
const jobs = await evaluate(bidi, popup.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      resolve(JSON.stringify((r && r.jobs || []).slice(-1).map(function (j) {
        return { status: j.status, error: j.error, componentName: j.componentName };
      })));
    });
  })`);
console.log('JOB:', jobs);
await killFirefox(bidi);
process.exit(0);