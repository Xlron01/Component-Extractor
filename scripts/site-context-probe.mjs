// What context attributes did the SOURCE page's canvases actually use? The
// replay hard-codes {antialias, preserveDrawingBuffer}; a mismatch (stencil,
// alpha, antialias, powerPreference) changes framebuffer/draw behavior.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/site-context');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const page = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: page.context, url: 'https://reactbits.dev/animations/crystalized-ball', wait: 'complete' });
await sleep(9000);
const info = await evaluate(bidi, page.context, `
  (function () {
    var out = { canvases: [], dpr: window.devicePixelRatio };
    Array.prototype.forEach.call(document.querySelectorAll('canvas'), function (c, i) {
      var g2 = null, g1 = null;
      try { g2 = c.getContext('webgl2'); } catch (e) {}
      if (!g2) { try { g1 = c.getContext('webgl'); } catch (e) {} }
      var gl = g2 || g1;
      out.canvases.push({
        i: i, cls: c.className, w: c.width, h: c.height,
        cssW: Math.round(c.getBoundingClientRect().width), cssH: Math.round(c.getBoundingClientRect().height),
        inBall: !!c.closest('.crystalized-ball'),
        context: gl ? (gl.constructor.name) : 'none-yet',
        attrs: gl ? gl.getContextAttributes() : null,
        drawingBuffer: gl ? gl.drawingBufferWidth + 'x' + gl.drawingBufferHeight : null,
        extFloat: gl ? !!gl.getExtension('EXT_color_buffer_float') : null,
        extHalfFloat: gl ? !!gl.getExtension('EXT_color_buffer_half_float') : null
      });
    });
    return out;
  })()`);
console.log('SITE CONTEXTS:', JSON.stringify(info, null, 1));
await killFirefox(bidi);
process.exit(0);