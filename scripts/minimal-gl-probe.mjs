// Minimal reproduction: in a file:// page with a fresh webgl2 context, build the
// same FBO the recorded log builds (RGBA16F + RGBA32F color attachments) and
// read checkFramebufferStatus. Also reports the color-buffer extensions.
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/minimal-gl');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

// a blank file:// page (same origin class as the downloaded artifact)
writeFileSync(join(EVIDENCE, 'blank.html'), '<!doctype html><meta charset=utf-8><title>blank</title>');
const page = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: page.context, url: 'file://' + join(EVIDENCE, 'blank.html'), wait: 'complete' });
await sleep(1500);

const r = await evaluate(bidi, page.context, `
  (function () {
    function mk() {
      var c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      var gl = c.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });
      if (!gl) return { error: 'no webgl2' };
      var out = { extensions: {} };
      out.extensions.EXT_color_buffer_float = !!gl.getExtension('EXT_color_buffer_float');
      out.extensions.EXT_color_buffer_half_float = !!gl.getExtension('EXT_color_buffer_half_float');
      out.extensions.OES_texture_float_linear = !!gl.getExtension('OES_texture_float_linear');
      out.vendor = gl.getParameter(gl.VERSION);
      function fboFor(internalFormat, type, w, h) {
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, gl.RGBA, type, null);
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        var e = gl.getError();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { name: internalFormat === 0x881A ? 'RGBA16F' : (internalFormat === 0x8814 ? 'RGBA32F' : 'RGBA8'),
                 status: st === gl.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')', err: e };
      }
      out.rgba8 = fboFor(gl.RGBA8, gl.UNSIGNED_BYTE, 64, 64);
      out.rgba16f = fboFor(0x881A, gl.HALF_FLOAT, 64, 64);
      out.rgba32f = fboFor(0x8814, gl.FLOAT, 64, 64);
      // EXACT recorded combo: internalFormat RGBA16F (0x881A) but type
      // UNSIGNED_BYTE (0x1401), size 1x1, data null, NEAREST filters
      out.readPixelsTest = (function () {
        // does readPixels(RGBA, FLOAT) actually work on an RGBA16F FBO here?
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, 0x881A, 4, 4, 0, 0x1908, 0x140B, null);
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        gl.viewport(0, 0, 4, 4);
        gl.clearColor(1, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        var clearErr = gl.getError();
        var px = new Float32Array(4 * 4 * 4);
        gl.readPixels(0, 0, 4, 4, gl.RGBA, gl.FLOAT, px);
        var readErr = gl.getError();
        var maxv = 0; for (var i = 0; i < px.length; i += 4) maxv = Math.max(maxv, px[i], px[i + 1], px[i + 2], px[i + 3]);
        // and via UNSIGNED_BYTE (the way the earlier probe read)
        var px2 = new Uint8Array(4 * 4 * 4);
        gl.readPixels(0, 0, 4, 4, gl.RGBA, gl.UNSIGNED_BYTE, px2);
        var byteErr = gl.getError();
        var maxb = 0; for (var i = 0; i < px2.length; i += 4) maxb = Math.max(maxb, px2[i], px2[i + 1], px2[i + 2]);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { fboStatus: st === gl.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')',
                 clearError: clearErr, floatReadErr: readErr, floatMax: maxv,
                 byteReadErr: byteErr, byteMax: maxb };
      })();
      out.exactRecorded1x1 = (function () {
        // EXACT recorded setup: texture #7 — NEAREST/CLAMP, 1x1, RGBA16F,
        // HALF_FLOAT, null data; then COLOR_ATTACHMENT0 into a fresh FBO.
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, 32882, gl.CLAMP_TO_EDGE);
        var e1 = gl.texImage2D(gl.TEXTURE_2D, 0, 0x881A, 1, 1, 0, 0x1908, 0x140B, null);
        var tErr = gl.getError();
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        var e2 = gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var aErr = gl.getError();
        var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        // then try drawing into it
        var drawErr = null;
        try { gl.clear(gl.COLOR_BUFFER_BIT); drawErr = gl.getError(); } catch (e) { drawErr = String(e); }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        return { texError: tErr, attachError: aErr, drawError: drawErr,
                 status: st === gl.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')' };
      })();
      out.recordedCombo = (function () {
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        var texErr = gl.texImage2D(gl.TEXTURE_2D, 0, 0x881A, 1, 1, 0, 0x1908, 0x1401, null);
        var afterTex = gl.getError();
        var fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        return { texImage2D_ret: texErr, texError: afterTex,
                 status: st === gl.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')',
                 renderable: gl.getTexParameter ? null : null };
      })();
      // with the extension FORCED on (getExtension returns the object when available)
      out.hasExt = { float: !!gl.getExtension('EXT_color_buffer_float'),
                     half: !!gl.getExtension('EXT_color_buffer_half_float') };
      return out;
    }
    return mk();
  })()`);
console.log('MINIMAL FBO TEST:', JSON.stringify(r, null, 1));
await killFirefox(bidi);
process.exit(0);