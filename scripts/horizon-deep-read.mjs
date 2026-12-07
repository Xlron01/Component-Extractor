// Horizon Bloom — deep page read: full demo-section structure, every
// protection/obstacle (blur, paywall, overlay, pointer interception), where the
// component's code actually lives (DOM vs bundled JS), and the visual state.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/horizon-deep-read');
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

// ── 1. the demo section: full structural read ──
const demo = await evaluate(bidi, site.context, `
  (function () {
    var section = document.querySelector('section.mb-10');
    if (!section) return { found: false };
    var out = { found: true, sectionRect: (function () { var r = section.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) }; })() };
    // walk the section: every element with tag/class/size/key styles
    out.tree = [];
    var els = section.querySelectorAll('*');
    Array.prototype.forEach.call(els, function (el) {
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      out.tree.push({
        tag: el.tagName.toLowerCase(),
        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 60),
        size: Math.round(r.width) + 'x' + Math.round(r.height),
        pos: cs.position, overflow: cs.overflow,
        filter: cs.filter === 'none' ? undefined : cs.filter.slice(0, 60),
        opacity: cs.opacity === '1' ? undefined : cs.opacity,
        blur: cs.backdropFilter === 'none' ? undefined : cs.backdropFilter.slice(0, 40),
        pe: cs.pointerEvents === 'auto' ? undefined : cs.pointerEvents,
        text: el.children.length === 0 ? (el.textContent || '').trim().slice(0, 30) : undefined
      });
    });
    out.tree = out.tree.slice(0, 30);
    // the SVGs: full read
    out.svgs = [];
    Array.prototype.forEach.call(section.querySelectorAll('svg'), function (svg) {
      var r = svg.getBoundingClientRect();
      out.svgs.push({
        cls: (svg.getAttribute('class') || '').slice(0, 50),
        viewBox: svg.getAttribute('viewBox'),
        size: Math.round(r.width) + 'x' + Math.round(r.height),
        paths: svg.querySelectorAll('path,circle,rect,line,polygon,polyline,ellipse,g').length,
        defs: svg.querySelectorAll('defs').length,
        gradients: svg.querySelectorAll('linearGradient,radialGradient').length,
        firstPathD: (svg.querySelector('path') || {}).getAttribute ? (svg.querySelector('path').getAttribute('d') || '').slice(0, 60) : null
      });
    });
    return out;
  })()`);
console.log('=== DEMO SECTION ===');
console.log(JSON.stringify(demo, null, 1).slice(0, 3000));
writeFileSync(join(EVIDENCE, 'demo-structure.json'), JSON.stringify(demo, null, 1));

// ── 2. protections: paywall, blur, overlays, login gates ──
const protections = await evaluate(bidi, site.context, `
  (function () {
    var out = {};
    // paywall wording anywhere
    var body = document.body.textContent || '';
    out.paywallWords = ['Unlock', 'Pro', 'Premium', 'Sign in', 'Login', 'Buy'].filter(function (w) {
      return body.indexOf(w) !== -1; });
    // elements covering the demo area (stacking)
    var section = document.querySelector('section.mb-10');
    if (section) {
      var r = section.getBoundingClientRect();
      var cx = Math.round(r.x + r.width / 2), cy = Math.round(r.y + r.height / 2);
      out.stackAtCenter = document.elementsFromPoint(cx, cy).slice(0, 6).map(function (e) {
        var cs = getComputedStyle(e);
        return e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).slice(0, 3).join('.') : '') +
          (cs.filter !== 'none' ? ' [filter]' : '') + (cs.opacity !== '1' ? ' [opacity:' + cs.opacity + ']' : '');
      });
    }
    // any full-page modal/dialog/paywall layer
    out.layers = [];
    Array.prototype.forEach.call(document.querySelectorAll('div'), function (el) {
      var cs = getComputedStyle(el);
      if ((cs.position === 'fixed' || cs.position === 'absolute') &&
          parseInt(cs.zIndex) > 10 && r_width(el) > 300) {
        out.layers.push({ cls: (typeof el.className === 'string' ? el.className : '').slice(0, 50),
          z: cs.zIndex, size: r_width(el) + 'x' + r_height(el),
          visible: cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0' });
      }
      function r_width(e) { return Math.round(e.getBoundingClientRect().width); }
      function r_height(e) { return Math.round(e.getBoundingClientRect().height); }
    });
    out.layers = out.layers.slice(0, 6);
    // is the demo content actually present (not placeholder)?
    out.demoText = section ? (section.textContent || '').trim().slice(0, 120) : null;
    out.scriptsOnPage = document.querySelectorAll('script[src]').length;
    out.inlineScripts = document.querySelectorAll('script:not([src])').length;
    return out;
    function r_width(e) { return Math.round(e.getBoundingClientRect().width); }
    function r_height(e) { return Math.round(e.getBoundingClientRect().height); }
  })()`);
console.log('=== PROTECTIONS ===');
console.log(JSON.stringify(protections, null, 1).slice(0, 1600));
writeFileSync(join(EVIDENCE, 'protections.json'), JSON.stringify(protections, null, 1));

// ── 3. visual state capture ──
const shot = await bidi.send('browsingContext.captureScreenshot', { context: site.context });
writeFileSync(join(EVIDENCE, 'page-full.png'), Buffer.from(shot.data, 'base64'));
console.log('page screenshot saved');

// ── 4. where does the component code live? (bundled JS inspection) ──
const jsResources = await evaluate(bidi, site.context, `
  (function () {
    return performance.getEntriesByType('resource')
      .filter(function (e) { return e.initiatorType === 'script' || /\\.js/.test(e.name); })
      .map(function (e) { return { url: e.name.slice(0, 90), size: e.transferSize, duration: Math.round(e.duration) }; })
      .slice(0, 12);
  })()`);
console.log('=== JS RESOURCES ===');
console.log(JSON.stringify(jsResources, null, 1).slice(0, 1200));
writeFileSync(join(EVIDENCE, 'js-resources.json'), JSON.stringify(jsResources, null, 1));

await killFirefox(bidi);
process.exit(0);