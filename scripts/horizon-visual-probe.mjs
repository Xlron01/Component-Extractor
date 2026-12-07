// locate the actual Horizon Bloom demo visual + its protection state
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
prepareProfile(join(ROOT, 'research/core-recovery/horizon-visual'));
startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(join(ROOT, 'research/core-recovery/horizon-visual'));
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);
const site = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: site.context, url: 'https://pro.reactbits.dev/docs/components/horizon-bloom', wait: 'complete' });
await sleep(12000);

const found = await evaluate(bidi, site.context, `
  (function () {
    // candidates: any element with a gradient/animated background or large
    // non-text visual between the h1 and the Customize panel
    var out = { candidates: [] };
    var h1 = document.querySelector('h1');
    var customize = document.querySelector('section.mb-10');
    var scope = h1 && customize ? h1.closest('main') || document.body : document.body;
    Array.prototype.forEach.call(scope.querySelectorAll('*'), function (el) {
      var r = el.getBoundingClientRect();
      if (r.width < 300 || r.height < 120 || r.width > 1100) return;
      var cs = getComputedStyle(el);
      var hasGradient = cs.backgroundImage && cs.backgroundImage !== 'none' && cs.backgroundImage.indexOf('gradient') !== -1;
      var hasCanvas = !!el.querySelector('canvas');
      var hasVideo = !!el.querySelector('video');
      var hasImg = !!el.querySelector('img');
      var animated = cs.animationName !== 'none';
      var kids = el.children.length;
      var textLen = (el.textContent || '').trim().length;
      if ((hasGradient || hasCanvas || hasVideo || animated) && kids <= 4) {
        var rect = { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
        var covered = document.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2));
        out.candidates.push({
          tag: el.tagName.toLowerCase(),
          cls: (typeof el.className === 'string' ? el.className : '').slice(0, 70),
          rect: rect,
          hasGradient: !!hasGradient, hasCanvas: hasCanvas, hasVideo: hasVideo, hasImg: hasImg,
          animated: animated, kids: kids, textLen: textLen,
          gradient: hasGradient ? cs.backgroundImage.slice(0, 70) : null,
          filter: cs.filter !== 'none' ? cs.filter.slice(0, 50) : null,
          coveredBy: covered && covered !== el ? (typeof covered.className === 'string' ? covered.className.slice(0, 40) : covered.tagName) : 'self'
        });
      }
    });
    out.candidates = out.candidates.slice(0, 8);
    // the Unlock section content
    var unlock = null;
    Array.prototype.forEach.call(document.querySelectorAll('h2,h3,button,a'), function (el) {
      if (/unlock/i.test(el.textContent || '')) {
        var r = el.getBoundingClientRect();
        unlock = unlock || [];
        unlock.push({ tag: el.tagName.toLowerCase(), text: el.textContent.trim().slice(0, 40), size: Math.round(r.width) + 'x' + Math.round(r.height) });
      }
    });
    out.unlock = unlock;
    return out;
  })()`);
console.log(JSON.stringify(found, null, 1).slice(0, 2400));
writeFileSync(join(ROOT, 'research/core-recovery/horizon-deep-read', 'visual-candidates.json'), JSON.stringify(found, null, 1));
process.exit(0);
