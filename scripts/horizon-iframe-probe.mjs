// Horizon Bloom: the demo IFRAME — src, origin, accessibility, inner structure,
// and whether the component render inside it is extractable.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/horizon-iframe');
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

const probe = await evaluate(bidi, site.context, `
  (function () {
    var out = { iframes: [] };
    Array.prototype.forEach.call(document.querySelectorAll('iframe'), function (f, i) {
      var r = f.getBoundingClientRect();
      var info = { i: i, size: Math.round(r.width) + 'x' + Math.round(r.height),
        inView: r.top < window.innerHeight && r.bottom > 0,
        src: (f.getAttribute('src') || '').slice(0, 120),
        srcdoc: f.hasAttribute('srcdoc') ? 'yes(' + f.getAttribute('srcdoc').length + ' chars)' : null,
        cls: (f.getAttribute('class') || '').slice(0, 50),
        sandbox: f.getAttribute('sandbox') };
      try {
        var d = f.contentDocument;
        info.access = d ? 'same-origin' : 'blocked';
        if (d) {
          info.inner = {
            title: d.title, canvases: d.querySelectorAll('canvas').length,
            svgs: d.querySelectorAll('svg').length, scripts: d.querySelectorAll('script').length,
            bodyChildren: d.body ? d.body.children.length : 0,
            bodyText: (d.body ? d.body.textContent : '').trim().slice(0, 80),
            gradients: (function () { var n = 0;
              Array.prototype.forEach.call(d.querySelectorAll('*'), function (el) {
                var cs = getComputedStyle(el);
                if (cs.backgroundImage.indexOf('gradient') !== -1) n++; });
              return n; })()
          };
        }
      } catch (e) { info.access = 'cross-origin: ' + String(e).slice(0, 50); }
      out.iframes.push(info);
    });
    return out;
  })()`);
console.log(JSON.stringify(probe, null, 1).slice(0, 2200));
writeFileSync(join(EVIDENCE, 'iframes.json'), JSON.stringify(probe, null, 1));

// if same-origin: go INSIDE the frame and read the component render
const frame = (probe.iframes || []).find(f => f.access === 'same-origin');
if (frame) {
  console.log('=== SAME-ORIGIN IFRAME: reading the inner render ===');
  const inner = await evaluate(bidi, site.context, `
    (function () {
      var f = document.querySelectorAll('iframe')[${frame.i}];
      var d = f.contentDocument;
      var out = {};
      // the component render: the visual elements inside
      out.visual = [];
      Array.prototype.forEach.call(d.body.querySelectorAll('*'), function (el) {
        var r = el.getBoundingClientRect();
        var cs = getComputedStyle(el);
        var grad = cs.backgroundImage.indexOf('gradient') !== -1;
        var animated = cs.animationName !== 'none';
        if ((grad || animated || el.tagName === 'CANVAS') && r.width > 100) {
          out.visual.push({ tag: el.tagName.toLowerCase(),
            cls: (typeof el.className === 'string' ? el.className : el.getAttribute('class') || '').slice(0, 50),
            size: Math.round(r.width) + 'x' + Math.round(r.height),
            gradient: grad ? cs.backgroundImage.slice(0, 80) : null,
            animated: animated ? cs.animationName : null,
            filter: cs.filter !== 'none' ? cs.filter.slice(0, 40) : null });
        }
      });
      out.visual = out.visual.slice(0, 8);
      // the scripts that render it
      out.scripts = Array.prototype.map.call(d.querySelectorAll('script'), function (s) {
        return { src: s.src ? s.src.slice(0, 80) : 'inline(' + (s.textContent || '').length + ' chars)',
                 module: s.type === 'module' };
      });
      // frame origin
      out.frameOrigin = d.location.origin + d.location.pathname.slice(0, 40);
      return out;
    })()`);
  console.log(JSON.stringify(inner, null, 1).slice(0, 2000));
  writeFileSync(join(EVIDENCE, 'inner-render.json'), JSON.stringify(inner, null, 1));
}
await killFirefox(bidi);
process.exit(0);