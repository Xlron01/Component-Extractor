// Bisect harness: extract the embedded replay script from the armed artifact and
// run it with targeted one-line patches. Each variant is loaded in a file:// tab
// and clip-screenshotted over the canvas; the one that paints = the defect.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/replay-bisect');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
const html = readFileSync(join(srcDir, files[files.length - 1]), 'utf8');

// Extract the whole replay IIFE (from `(function(){` after `data-suid-generic-replay` to the matching `})();`).
const startIdx = html.indexOf('(function(){\nvar SETUP=');
if (startIdx === -1) { console.error('replay script not found'); process.exit(1); }
// find the end: the script tag that contains it
const scriptOpen = html.lastIndexOf('<script>', startIdx);
const scriptClose = html.indexOf('</script>', startIdx);
const replaySrc = html.slice(startIdx, scriptClose).trim();
console.log('replay script length:', replaySrc.length);

const VARIANTS = {
  baseline: (s) => s,
  // force the canvas to match the site's context attributes
  siteAttrs: (s) => s.replace(
    "var gl=c.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});",
    "var gl=c.getContext('webgl2',{antialias:false,preserveDrawingBuffer:false});"),
  // disable face culling before every frame
  noCull: (s) => s.replace(
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;',
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;try{gl.disable(gl.CULL_FACE);}catch(e){}'),
  // force a full-size viewport before every frame
  fullViewport: (s) => s.replace(
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;',
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;try{gl.viewport(0,0,926,498);}catch(e){}'),
  // drawBuffers → color attachment 0 only before every frame
  singleDrawBuffer: (s) => s.replace(
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;',
    'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;try{gl.drawBuffers([gl.COLOR_ATTACHMENT0]);}catch(e){}'),
  // combination of the two most plausible
  combo: (s) => s.replace(
    "var gl=c.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true});",
    "var gl=c.getContext('webgl2',{antialias:false,preserveDrawingBuffer:false});")
    .replace(
      'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;',
      'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;try{gl.disable(gl.CULL_FACE);gl.viewport(0,0,926,498);}catch(e){}')
};

for (const [name, patch] of Object.entries(VARIANTS)) {
  const patched = patch(replaySrc);
  const page = `<!doctype html><meta charset="utf-8"><title>bisect ${name}</title>
<body style="margin:0;background:#1c1b22">
<div style="position:relative;width:926px;height:498px">
<canvas data-suid-generic-replay="true" width="926" height="498" style="position:absolute;inset:0;width:926px;height:498px"></canvas>
</div>
<script>${patched}</script>
</body>`;
  const path = join(EVIDENCE, `variant-${name}.html`);
  writeFileSync(path, page);
  const tab = await bidi.send('browsingContext.create', { type: 'tab' });
  try {
    await bidi.send('browsingContext.navigate', { context: tab.context, url: 'file://' + path, wait: 'complete' });
    await sleep(6000);
    const st = await evaluate(bidi, tab.context, `
      (function () {
        var c = document.querySelector('canvas[data-suid-generic-replay]');
        return { frames: window.__suidReplayFrames || 0, error: window.__suidReplayError || null };
      })()`);
    const shot = await bidi.send('browsingContext.captureScreenshot', { context: tab.context });
    writeFileSync(join(EVIDENCE, `variant-${name}.png`), Buffer.from(shot.data, 'base64'));
    console.log(`${name}: ${JSON.stringify(st)}`);
  } catch (e) {
    console.log(`${name}: ERROR ${String(e).slice(0, 120)}`);
  }
  await bidi.send('browsingContext.close', { context: tab.context }).catch(() => {});
}
await killFirefox(bidi);
process.exit(0);