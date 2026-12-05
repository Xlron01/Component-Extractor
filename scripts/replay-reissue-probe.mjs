// Decisive: at the FIRST framebufferTexture2D, capture (a) which texture object
// was bound during the preceding texImage2D vs (b) which object is attached, and
// (c) whether re-issuing the recorded texImage2D on the ATTACHED object repairs
// the framebuffer. Distinguishes binding divergence from format/state issues.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/replay-reissue');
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
html = html.replace(ANCHOR, `${ANCHOR}
 if(!window.__cap){
  if(e.m==='texImage2D'){ window.__lastBound = gl.getParameter(gl.TEXTURE_BINDING_2D); window.__lastTexArgs = JSON.stringify(e.a); }
  if(e.m==='framebufferTexture2D'){
   window.__cap = true;
   window.__capData = (function(){
    var attached = a[3];
    var bound = window.__lastBound;
    var o = { sameObject: bound === attached,
              boundType: bound && bound.constructor.name,
              attachedType: attached && attached.constructor.name,
              lastTexArgs: window.__lastTexArgs,
              attArgs: JSON.stringify(e.a),
              statusBefore: (function(){var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})() };
    // (1) what is the ATTACHED texture's level-0 size? (getTexLevelParameter is
    //     missing on this context, so test functionally instead)
    gl.bindTexture(gl.TEXTURE_2D, attached);
    var texErr0 = gl.getError();
    o.errBeforeRetex = texErr0;
    // (2) re-issue the exact recorded texImage2D on the ATTACHED object
    var args = JSON.parse(window.__lastTexArgs);
    gl.texImage2D(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], null);
    o.retexError = gl.getError();
    o.statusAfterRetex = (function(){var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})();
    // (3) full redraw attempt into the FBO
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.getParameter(gl.FRAMEBUFFER_BINDING));
    gl.clear(gl.COLOR_BUFFER_BIT);
    o.clearError = gl.getError();
    // (4) fresh control texture with the same recorded args
    var ctl = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, ctl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], null);
    o.ctlTexError = gl.getError();
    var ctlFbo = gl.createFramebuffer();
    var prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, ctlFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ctl, 0);
    o.ctlStatus = (function(){var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})();
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    return o;
   })();
  }
 }`);
const patched = join(EVIDENCE, 'artifact-reissue.html');
writeFileSync(patched, html);

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + patched, wait: 'complete' });
await sleep(5000);
console.log('CAPTURE:', JSON.stringify(await evaluate(bidi, view.context, `window.__capData || 'never'`), null, 1));
console.log('REPLAY STATE:', JSON.stringify(await evaluate(bidi, view.context,
  `({frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null})`)));
await killFirefox(bidi);
process.exit(0);