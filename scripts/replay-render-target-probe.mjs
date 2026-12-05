// After the FIRST scene draw, read the RENDER TARGET content properly (RGBA16F
// needs gl.FLOAT), plus the framebuffer/drawBuffers state at that moment.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/replay-rt');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
const src = join(srcDir, files[files.length - 1]);
let html = readFileSync(src, 'utf8');
const ANCHOR = 'r=gl[e.m].apply(gl,a);if(e.r&&CREATE.has(e.m))map.set(e.r,r);';
if (html.indexOf(ANCHOR) === -1) { console.error('anchor not found'); process.exit(1); }
// After the SCENE draw (frame 0, the first drawArrays while FBO#7-ish is bound
// with a 926x498 viewport), snapshot: framebuffer status, drawBuffers state,
// and the render target pixels (FLOAT read).
html = html.replace(ANCHOR, `${ANCHOR}
 if(ready && !window.__rtSnap && e.m==='drawArrays'){
  var fbo0 = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  if (fbo0) {
   window.__rtSnap = true;
   window.__rtData = (function(){
    var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    var err = gl.getError();
    // read the BALL region (center 463,249 radius ~174) AND the whole target max
    var bx = 463 - 128, by = 249 - 128;
    var px = new Float32Array(256 * 256 * 4);
    gl.readPixels(bx, by, 256, 256, gl.RGBA, gl.FLOAT, px);
    var maxv = 0, nonzero = 0;
    for (var i = 0; i < px.length; i += 4) {
      var m = Math.max(px[i], px[i + 1], px[i + 2], px[i + 3]);
      if (m > maxv) maxv = m;
      if (m > 0.0001) nonzero++;
    }
    var all = new Float32Array(926 * 498 * 4);
    gl.readPixels(0, 0, 926, 498, gl.RGBA, gl.FLOAT, all);
    var allMax = 0, allNz = 0;
    for (var i = 0; i < all.length; i += 4) {
      var m = Math.max(all[i], all[i + 1], all[i + 2], all[i + 3]);
      if (m > allMax) allMax = m;
      if (m > 0.0001) allNz++;
    }
    window.__rtAll = { allMax: allMax, allNz: allNz, total: 926 * 498 };
    var db = [];
    for (var n = 0; n < 8; n++) {
      var v = gl.getParameter(gl.DRAW_BUFFER0 + n);
      db.push(v === null ? 'null' : (v === gl.NONE ? 'NONE' : v));
    }
    var vp = gl.getParameter(gl.VIEWPORT);
    var program = gl.getParameter(gl.CURRENT_PROGRAM);
    var linked = program ? gl.getProgramParameter(program, gl.LINK_STATUS) : 'no-program';
    var vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    var buf = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    return { status: st === gl.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')',
             err: err, rtNonZero: nonzero, rtMax: maxv, drawBuffers: db,
             firstDraw: { m: e.m, args: e.a, program: gl.getParameter(gl.CURRENT_PROGRAM) ? 'set' : null },
             viewport: vp ? [vp[0], vp[1], vp[2], vp[3]] : null,
             programLinked: linked,
             hasProgram: !!program,
             depthTest: gl.getParameter(gl.DEPTH_TEST),
             blend: gl.getParameter(gl.BLEND),
             cull: gl.getParameter(gl.CULL_FACE),
             errAfter: gl.getError() };
   })();
  }
 }`);
const patched = join(EVIDENCE, 'artifact-rt.html');
writeFileSync(patched, html);

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + patched, wait: 'complete' });
await sleep(6000);
console.log('RT SNAPSHOT:', JSON.stringify(await evaluate(bidi, view.context, `window.__rtData || 'never'`), null, 1));
console.log('STATE:', JSON.stringify(await evaluate(bidi, view.context,
  `({frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null, rtAll: window.__rtAll || null})`)));
await killFirefox(bidi);
process.exit(0);