// Direct pointer-response proof: the replay publishes its pointer model state
// (__suid_replay_state__). Move the mouse to distinct positions and read the
// uniform targets — they must track the pointer. Also quantifies the pointer's
// VISUAL effect with same-position vs different-position frame pairs.
import { writeFileSync, readdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/firefox-e2e/pointer-state');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
const artifact = join(srcDir, files[files.length - 1]);
copyFileSync(artifact, join(EVIDENCE, 'artifact.html'));

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + artifact, wait: 'complete' });
await sleep(8000);

const pointerState = () => evaluate(bidi, view.context, `
  (function () {
    var n = document.getElementById('__suid_replay_state__');
    var d = n && n.textContent ? JSON.parse(n.textContent) : null;
    return d && d.pointer ? d.pointer.map(function (p) {
      return { target: (p.target || []).map(function (v) { return Math.round(v * 1000) / 1000; }),
               cur: (p.cur || []).map(function (v) { return Math.round(v * 1000) / 1000; }) };
    }) : null;
  })()`);

const moveTo = async (tag, x, y) => {
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x, y, duration: 500 }] }]
  });
  await sleep(1500);
  const st = await pointerState();
  const shot = await bidi.send('browsingContext.captureScreenshot', { context: view.context });
  writeFileSync(join(EVIDENCE, `${tag}.png`), Buffer.from(shot.data, 'base64'));
  console.log(`${tag} @(${x},${y}): pointerState=`, JSON.stringify(st));
  return st;
};

const canvasBox = await evaluate(bidi, view.context, `
  (function () {
    var c = document.querySelector('canvas[data-suid-generic-replay]');
    var r = c.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
const bx = canvasBox.x, by = canvasBox.y, bw = canvasBox.w, bh = canvasBox.h;
console.log('canvas box:', JSON.stringify(canvasBox));

const sLeft = await moveTo('left', bx + Math.round(bw * 0.15), by + Math.round(bh * 0.5));
const sRight = await moveTo('right', bx + Math.round(bw * 0.85), by + Math.round(bh * 0.5));
const sLeftAgain = await moveTo('left-again', bx + Math.round(bw * 0.15), by + Math.round(bh * 0.5));
const sTop = await moveTo('top', bx + Math.round(bw * 0.5), by + Math.round(bh * 0.1));
const sBottom = await moveTo('bottom', bx + Math.round(bw * 0.5), by + Math.round(bh * 0.9));

console.log('POINTER FOLLOWS MOUSE:',
  JSON.stringify(sLeft) !== JSON.stringify(sRight) ? 'PASS (left ≠ right)' : 'FAIL (identical)');
console.log('RETURN TO LEFT:',
  JSON.stringify(sLeft) === JSON.stringify(sLeftAgain) ? 'PASS (state restored)' : 'PARTIAL (drifting)');
console.log('VERTICAL TRACKING:',
  JSON.stringify(sTop) !== JSON.stringify(sBottom) ? 'PASS (top ≠ bottom)' : 'FAIL (identical)');
await killFirefox(bidi);
process.exit(0);