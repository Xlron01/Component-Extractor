// Instrument a COPY of the armed artifact: wrap every replayed GL call with a
// getError() probe and report the first calls that raise GL errors (1286 =
// INVALID_FRAMEBUFFER_OPERATION on frame 0 was the symptom).
import { readFileSync, writeFileSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/replay-error');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
if (!files.length) { console.error('no artifact to probe'); process.exit(1); }
const src = join(srcDir, files[files.length - 1]);
let html = readFileSync(src, 'utf8');
const ANCHOR = 'r=gl[e.m].apply(gl,a);if(e.r&&CREATE.has(e.m))map.set(e.r,r);';
if (html.indexOf(ANCHOR) === -1) { console.error('replay anchor not found — not a replay artifact'); process.exit(1); }
html = html.replace(ANCHOR, `${ANCHOR}
 var _wgl=function(x){return x&&typeof x==='object'&&x.constructor&&/WebGL/.test(x.constructor.name);};
 if(e.m==='framebufferTexture2D'&&a.length>=4&&a[0]&&a[3]){(window.__fboAtts=window.__fboAtts||[]).push({fbo:gl.getParameter(gl.FRAMEBUFFER_BINDING),att:a[1],tex:a[3],frame:fi});}
 if(/framebuffer/i.test(e.m)||e.m==='checkFramebufferStatus'){(window.__fboTrace=window.__fboTrace||[]).push({m:e.m,frame:fi,
   args:e.a.map(function(x){return (x&&typeof x==='object'&&_wgl(x))?'['+x.constructor.name+']':(typeof x==='string'?x.slice(0,50):x);}),
   resolved:a.filter(_wgl).length, objs:a.filter(_wgl).map(function(x){return x.constructor.name;}),
   status:(function(){var f=gl.getParameter(gl.FRAMEBUFFER_BINDING);if(!f)return 'DEF';
     var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})()});}
 if(e.m==='texParameteri'&&(window.__texParamTrace=window.__texParamTrace||[]).length<60){(window.__texParamTrace=window.__texParamTrace||[]).push({frame:fi,
   args:e.a.map(function(x){return (x&&typeof x==='object')?(x.__obj!==undefined?'obj#'+x.__obj:JSON.stringify(x).slice(0,40)):x;})});}
 if(e.m==='texImage2D'&&(window.__texTrace=window.__texTrace||[]).length<50){(window.__texTrace=window.__texTrace||[]).push({frame:fi,
   args:e.a.map(function(x){return (x&&typeof x==='object')?(x.__obj!==undefined?'obj#'+x.__obj:JSON.stringify(x).slice(0,40)):x;}),
   resolved:a.filter(_wgl).length});}
 var _ge=gl.getError();if(_ge&&_ge!==1280){(window.__dbg=window.__dbg||[]).push({err:_ge,m:e.m,frame:fi,
   fbo:gl.getParameter(gl.FRAMEBUFFER_BINDING)?'FBO#':'default',
   status:(function(){var f=gl.getParameter(gl.FRAMEBUFFER_BINDING);if(!f)return 'DEFAULT-COMPLETE';
     var st=gl.checkFramebufferStatus(gl.FRAMEBUFFER);
     return st===gl.FRAMEBUFFER_COMPLETE?'COMPLETE':'INCOMPLETE('+st+')';})(),
   a:JSON.stringify(e.a).slice(0,120)});}`);
const patched = join(EVIDENCE, 'artifact-instrumented.html');
writeFileSync(patched, html);
console.log('patched artifact:', statSync(patched).size, 'bytes (source', statSync(src).size, ')');

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + patched, wait: 'complete' });
await sleep(8000);

const out = await evaluate(bidi, view.context, `
  (function () {
    var dbg = window.__dbg || [];
    var seen = {}, uniq = [];
    dbg.forEach(function (d) { var k = d.err + '|' + d.m + '|' + d.status; if (!seen[k]) { seen[k] = 1; uniq.push(d); } });
    return {
      replayFrames: window.__suidReplayFrames || 0,
      replayError: window.__suidReplayError || null,
      errorCount: dbg.length,
      uniqueErrors: uniq.length,
      firstErrors: uniq.slice(0, 8),
      fboTrace: (window.__fboTrace || []).slice(0, 70),
      texTrace: (window.__texTrace || []).slice(0, 50),
      // Live state check at the moment of the FIRST INCOMPLETE FBO: patch the
      // instrumentation to snapshot the attachment texture's filter params.
      // Full inventory of every FBO↔texture attachment in the replay: for each
      // attachment read the texture's level-0 size/format and the FBO status.
      attachmentInventory: (function () {
        try {
          var c = document.querySelector('canvas[data-suid-generic-replay]');
          if (!c) return 'no canvas';
          var g = c.getContext('webgl2');
          var seen = {}, out = [];
          (window.__fboAtts || []).forEach(function (a) {
            var k = a.att + ':' + (a.tex && a.tex.constructor.name);
            if (seen[k]) return; seen[k] = 1;
            var info = { frame: a.frame, att: a.att === 36064 ? 'COLOR' : (a.att === 36065 ? 'DEPTH' : 'att' + a.att) };
            var prev = g.getParameter(g.FRAMEBUFFER_BINDING);
            g.bindFramebuffer(g.FRAMEBUFFER, a.fbo);
            info.status = (function () { var st = g.checkFramebufferStatus(g.FRAMEBUFFER); return st === g.FRAMEBUFFER_COMPLETE ? 'COMPLETE' : 'INCOMPLETE(' + st + ')'; })();
            var ptex = g.getParameter(g.TEXTURE_BINDING_2D);
            g.bindTexture(g.TEXTURE_2D, a.tex);
            try { info.w = g.getTexLevelParameter(g.TEXTURE_2D, 0, g.TEXTURE_WIDTH); } catch (e) { info.w = 'ERR'; }
            try { info.h = g.getTexLevelParameter(g.TEXTURE_2D, 0, g.TEXTURE_HEIGHT); } catch (e) { info.h = 'ERR'; }
            try { info.fmt = g.getTexLevelParameter(g.TEXTURE_2D, 0, g.TEXTURE_INTERNAL_FORMAT); } catch (e) { info.fmt = 'ERR'; }
            info.minFilter = g.getTexParameter(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER);
            g.bindTexture(g.TEXTURE_2D, ptex);
            g.bindFramebuffer(g.FRAMEBUFFER, prev);
            out.push(info);
          });
          return out;
        } catch (e) { return String(e); }
      })(),
      contextAttrs: (function () {
        var c = document.querySelector('canvas[data-suid-generic-replay]');
        if (!c) return null;
        var gl = c.getContext('webgl2');
        return gl ? { drawingBufferWidth: gl.drawingBufferWidth, drawingBufferHeight: gl.drawingBufferHeight,
                     hasDepth: !!gl.getContextAttributes && gl.getContextAttributes().depth,
                     hasStencil: gl.getContextAttributes ? gl.getContextAttributes().stencil : null,
                     antialias: gl.getContextAttributes ? gl.getContextAttributes().antialias : null } : null;
      })()
    };
  })()`);
console.log('SUMMARY:', JSON.stringify({
  replayFrames: out.replayFrames, replayError: out.replayError,
  errorCount: out.errorCount, uniqueErrors: out.uniqueErrors
}));
console.log('FBO TRACE:');
for (const t of out.fboTrace) {
  console.log(`  f${t.frame} ${t.m} resolved=${t.resolved} ${t.status} args=${JSON.stringify(t.args).slice(0, 150)}`);
}
console.log('FIRST ERRORS:', JSON.stringify(out.firstErrors));
console.log('TEX TRACE:');
for (const t of out.texTrace) {
  console.log(`  f${t.frame} texImage2D resolved=${t.resolved} args=${JSON.stringify(t.args).slice(0, 160)}`);
}
console.log('TEX PARAM TRACE:');
for (const t of (out.texParamTrace || [])) {
  console.log(`  f${t.frame} texParameteri args=${JSON.stringify(t.args).slice(0, 120)}`);
}
console.log('ATTACHMENT INVENTORY:', JSON.stringify(out.attachmentInventory));
await killFirefox(bidi);
process.exit(0);