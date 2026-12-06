// Decisive pointer-visual proof: patch a copy of the T6b artifact so the
// recorded-frame cycle is FROZEN (fi constant) — only the pointer lerp moves.
// Then capture at A, B, A again. If A1 ≈ A2 and B differs measurably, the
// pointer genuinely drives the rendering (not animation drift).
import { readFileSync, writeFileSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/crr-2026-12/T6b-pointer-visual');
prepareProfile(EVIDENCE);
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

const srcDir = join(ROOT, 'research/crr-2026-12/T6b-webgl-replay-pointer');
const artifact = existsSync(srcDir + '/artifact.html') ? srcDir + '/artifact.html' : null;
if (!artifact) { console.error('no T6b artifact'); process.exit(1); }
let html = readFileSync(artifact, 'utf8');
// freeze the frame cycle: fi never advances → the animation is static; only the
// pointer lerp (PSTATE) keeps moving the uniform.
const FROZEN = 'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return; PSTATE.forEach(function(s){for(var k=0;k<s.cur.length;k++){var tv=s.target[k];if(tv!==null)s.cur[k]+=(tv-s.cur[k])*0.18;}}); var f=FRAMES[fi%FRAMES.length];try{for(var i=0;i<f.length;i++)run(f[i]);}catch(err){fail(err);ready=false;return;} publishState();}';
const ORIG = 'function tick(){requestAnimationFrame(tick);if(pending>0||!ready)return;';
if (html.indexOf(ORIG) === -1) { console.error('tick anchor not found'); process.exit(1); }
// replace the whole tick function (from its declaration to the following 'var fi=0;')
const start = html.indexOf('function tick(){requestAnimationFrame(tick);');
const endMarker = 'var fi=0;';
const end = html.indexOf(endMarker, start);
html = html.slice(0, start) + FROZEN + '\n' + html.slice(end);
const patched = join(EVIDENCE, 'frozen.html');
writeFileSync(patched, html);

const view = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: view.context, url: 'file://' + patched, wait: 'complete' });
await sleep(6000);

const box = await evaluate(bidi, view.context, `
  (function () {
    var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
    var r = c.getBoundingClientRect();
    return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) });
  })()`);
const b = JSON.parse(box);
console.log('canvas box:', JSON.stringify(b));

async function moveAndShot(tag, fx, fy) {
  await bidi.send('input.performActions', {
    context: view.context,
    actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [{ type: 'pointerMove', x: b.x + Math.round(b.w * fx), y: b.y + Math.round(b.h * fy), duration: 400 }] }]
  });
  await sleep(2500); // let the lerp converge
  const st = await evaluate(bidi, view.context, `
    (function () {
      var n = document.getElementById('__suid_replay_state__');
      var d = n && n.textContent ? JSON.parse(n.textContent) : null;
      return d && d.pointer ? JSON.stringify(d.pointer.map(function (p) { return p.cur; })) : null;
    })()`);
  const shot = await bidi.send('browsingContext.captureScreenshot', {
    context: view.context, clip: { type: 'box', x: b.x, y: b.y, width: b.w, height: b.h } });
  writeFileSync(join(EVIDENCE, tag + '.png'), Buffer.from(shot.data, 'base64'));
  console.log(`${tag} @(${fx},${fy}) pointerCur=${st}`);
  return st;
}

await moveAndShot('A1', 0.15, 0.85);
await moveAndShot('B', 0.85, 0.15);
await moveAndShot('A2', 0.15, 0.85);
await moveAndShot('C', 0.5, 0.5);
await killFirefox(bidi);
process.exit(0);