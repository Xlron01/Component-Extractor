// One-shot replay instrumentation: patch ONLY the first
// framebufferTexture2D frame of the replay and inspect the texture's level-0
// state IMMEDIATELY (no cyclic-replay interference). Also replicate the exact
// recorded FBO in a fresh context to find the minimal reproducer.
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/replay-once');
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
// After EVERY call: if a framebuffer attachment just happened, snapshot the
// texture's level-0 params and the FBO status right there, then stop.
html = html.replace(ANCHOR, `${ANCHOR}
 if(e.m==='compileShader'&&a[0]){var cs=gl.getShaderParameter(a[0],gl.COMPILE_STATUS);
  if(!cs&&!window.__shaderFail)window.__shaderFail={m:e.m,log:(gl.getShaderInfoLog(a[0])||'').slice(0,600)};}
 if(e.m==='linkProgram'&&a[0]){var ls=gl.getProgramParameter(a[0],gl.LINK_STATUS);
  if(!ls&&!window.__progFail)window.__progFail={m:e.m,log:(gl.getProgramInfoLog(a[0])||'').slice(0,600)};}
 if(e.m==='framebufferTexture2D'&&!window.__snapped){
  window.__snapped=true;
  var f=gl.getParameter(gl.FRAMEBUFFER_BINDING);
  var tex=a[3], snap={m:e.m,fboBound:!!f,att:a[1]};
  snap.status=(function(){var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})();
  snap.texType=tex&&tex.constructor?tex.constructor.name:String(tex);
  snap.errBefore=gl.getError();
  snap.texLevel0=(function(){
    if(!tex)return 'no-tex';
    var prev=gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.bindTexture(gl.TEXTURE_2D,tex);
    var o={};
    try{o.width=gl.getTexLevelParameter(gl.TEXTURE_2D,0,gl.TEXTURE_WIDTH);}catch(e){o.width=String(e).slice(0,80);}
    try{o.height=gl.getTexLevelParameter(gl.TEXTURE_2D,0,gl.TEXTURE_HEIGHT);}catch(e){o.height=String(e).slice(0,80);}
    try{o.fmt=gl.getTexLevelParameter(gl.TEXTURE_2D,0,gl.TEXTURE_INTERNAL_FORMAT);}catch(e){o.fmt=String(e).slice(0,80);}
    try{o.minFilter=gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER);}catch(e){o.minFilter=String(e).slice(0,60);}
    try{o.wrapS=gl.getTexParameter(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S);}catch(e){o.wrapS=String(e).slice(0,60);}
    o.errAfter=gl.getError();
    gl.bindTexture(gl.TEXTURE_2D,prev);
    return o;})();
  snap.ctxAttrs=gl.getContextAttributes();
  snap.who={ ctor:gl.constructor&&gl.constructor.name,
             isWebGL2:(typeof WebGL2RenderingContext!=='undefined')&&(gl instanceof WebGL2RenderingContext),
             hasTexLevelParam:typeof gl.getTexLevelParameter,
             version:gl.getParameter(gl.VERSION),
             shadingLang:gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
             maxColorAtt:gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
             methods:['framebufferTexture2D','drawBuffers','texStorage2D','createVertexArray','bindVertexArray','vertexAttribDivisor','uniformBlockBinding','getTexLevelParameter','texImage2D','checkFramebufferStatus','createTexture','bindTexture'].map(function(m){return m+':'+typeof gl[m];}),
             canvasInDoc:!!(c.ownerDocument&&c.ownerDocument.contains(c)),
             canvasW:c.width,canvasH:c.height };
  snap.extFloat=!!gl.getExtension('EXT_color_buffer_float');
  window.__snap=snap;
 }`);
const patched = join(EVIDENCE, 'artifact-once.html');
writeFileSync(patched, html);

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + patched, wait: 'complete' });
await sleep(5000);
console.log('SNAP:', JSON.stringify(await evaluate(bidi, view.context, `window.__snap || 'never-attached'`), null, 1));
console.log('SHADER FAIL:', JSON.stringify(await evaluate(bidi, view.context, `window.__shaderFail || null`)));
console.log('PROGRAM FAIL:', JSON.stringify(await evaluate(bidi, view.context, `window.__progFail || null`)));
await killFirefox(bidi);
process.exit(0);