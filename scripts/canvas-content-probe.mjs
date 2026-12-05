// What is actually on the replay canvas? Read its pixels directly
// (toDataURL with preserveDrawingBuffer), clip-screenshot the canvas region,
// and check whether the replayed programs linked.
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/canvas-content');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
const artifact = join(srcDir, files[files.length - 1]);
const { copyFileSync } = await import('node:fs');
copyFileSync(artifact, join(EVIDENCE, 'artifact.html'));

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + artifact, wait: 'complete' });
await sleep(8000);

console.log('STATE:', JSON.stringify(await evaluate(bidi, view.context, `
  (function () {
    var canvas = document.querySelector('canvas[data-suid-generic-replay]');
    var gl = canvas && canvas.getContext('webgl2');
    var r = canvas.getBoundingClientRect();
    return {
      frames: window.__suidReplayFrames || 0,
      error: window.__suidReplayError || null,
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      hasGL: !!gl,
      urlHead: (canvas.toDataURL ? canvas.toDataURL().slice(0, 60) : 'no toDataURL')
    };
  })()`)));

// pixel histogram of the canvas itself (alpha coverage)
console.log('CANVAS PIXELS:', JSON.stringify(await evaluate(bidi, view.context, `
  (function () {
    var canvas = document.querySelector('canvas[data-suid-generic-replay]');
    var w = canvas.width, h = canvas.height;
    var gl = canvas.getContext('webgl2');
    var px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    var opaque = 0, colored = 0, nonBlack = 0;
    for (var i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 8) opaque++;
      if (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8) nonBlack++;
      if (px[i + 3] > 8 && (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8)) colored++;
    }
    var hist = {};
    for (var i = 0; i < px.length; i += 4 * 997) {
      var k = px[i] + ',' + px[i + 1] + ',' + px[i + 2] + ',' + px[i + 3];
      hist[k] = (hist[k] || 0) + 1;
    }
    return { w: w, h: h, opaque: opaque, nonBlack: nonBlack, colored: colored,
             total: w * h, sample: hist };
  })()`)));

// clip screenshot of just the canvas rect
const box = JSON.parse((await evaluate(bidi, view.context, `
  (function () {
    var canvas = document.querySelector('canvas[data-suid-generic-replay]');
    var r = canvas.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
  })()`)));
const clip = await bidi.send('browsingContext.captureScreenshot', { context: view.context, clip: { type: 'box', ...box } });
writeFileSync(join(EVIDENCE, 'canvas-clip.png'), Buffer.from(clip.data, 'base64'));
console.log('clip saved', box);
await killFirefox(bidi);
process.exit(0);