// Probe the DOWNLOADED armed artifact: does the embedded replay live?
// Distinguishes: (a) replay dead (setup error / no GL), (b) replay animating but
// pointer-insensitive, (c) replay reacting to the pointer.
import { writeFileSync, readdirSync, existsSync, statSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/downloaded-replay');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

// Use the LAST armed artifact produced by the armed test (copy it defensively).
const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
if (!files.length) { console.error('no artifact to probe'); process.exit(1); }
const artifact = join(srcDir, files[files.length - 1]);
copyFileSync(artifact, join(EVIDENCE, 'artifact.html'));
console.log('artifact:', artifact, statSync(artifact).size, 'bytes');

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + artifact, wait: 'complete' });
await sleep(6000);

const state = async () => evaluate(bidi, view.context, `
  (function () {
    var canvas = document.querySelector('[data-suid-generic-replay="true"]') ||
                 document.querySelector('canvas');
    var scripts = document.querySelectorAll('script');
    return {
      canvases: document.querySelectorAll('canvas').length,
      canvasSize: canvas ? canvas.width + 'x' + canvas.height : null,
      scripts: scripts.length,
      scriptTypes: Array.prototype.map.call(scripts, function (s) { return s.getAttribute('type') || 'js'; }).slice(0, 6),
      replayFrames: window.__suidReplayFrames || 0,
      replayError: window.__suidReplayError || null,
      replaySetupError: window.__suidReplaySetupError || null,
      fallbackVisible: (function () {
        var fb = document.querySelector('[data-suid-static-fallback]');
        if (!fb) return null;
        var cs = getComputedStyle(fb);
        return cs.display + '/' + cs.visibility;
      })(),
      hasGL: (function () { try { return !!document.createElement('canvas').getContext('webgl2') || !!document.createElement('canvas').getContext('webgl'); } catch (e) { return String(e); } })()
    };
  })()`);

console.log('STATE:', JSON.stringify(await state()));

// Does the replay ANIMATE over time without any pointer input?
const sA = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
writeFileSync(join(EVIDENCE, 'time-A.png'), Buffer.from(sA.data, 'base64'));
await sleep(1500);
const sB = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
writeFileSync(join(EVIDENCE, 'time-B.png'), Buffer.from(sB.data, 'base64'));

console.log('REPLAY-STATE:', JSON.stringify(await evaluate(bidi, view.context, `
  (function () {
    var canvas = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
    return { frames: window.__suidReplayFrames || 0,
             error: window.__suidReplayError || null,
             setupError: window.__suidReplaySetupError || null,
             canvasSize: canvas ? canvas.width + 'x' + canvas.height : null,
             canvasStyle: canvas ? canvas.getAttribute('style') : null,
             fallbackDisplay: (function () { var fb = document.querySelector('[data-suid-static-fallback]');
               return fb ? getComputedStyle(fb).display : null; })(),
             bodyBg: getComputedStyle(document.body).backgroundColor };
  })()`)));
// Now the pointer: sweep across the canvas region.
const box = await evaluate(bidi, view.context, `
  (function () {
    var c = document.querySelector('canvas');
    if (!c) return null;
    var r = c.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  })()`);
if (box) {
  for (const [tag, x, y] of [['p1', box.x - 60, box.y - 40], ['p2', box.x + 60, box.y + 40]]) {
    await bidi.send('input.performActions', {
      context: view.context,
      actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [{ type: 'pointerMove', x, y, duration: 400 }] }]
    });
    await sleep(1200);
    const s = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
    writeFileSync(join(EVIDENCE, `${tag}.png`), Buffer.from(s.data, 'base64'));
  }
}
console.log('STATE after pointer:', JSON.stringify(await state()));
await killFirefox(bidi);
process.exit(0);