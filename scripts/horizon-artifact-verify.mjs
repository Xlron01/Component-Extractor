// Independent verification of the Horizon Bloom artifact (file://, no extension)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, sleep, evaluate, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART = join(ROOT, 'research/core-recovery/horizon-extract/artifact.html');
prepareProfile(join(ROOT, 'research/core-recovery/horizon-verify'));
const bidi = await startFirefox(join(ROOT, 'research/core-recovery/horizon-verify'));
await bidi.send('session.new', { capabilities: {} });
const tab = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: tab.context, url: 'file://' + ART, wait: 'complete' });
await sleep(6000);
const st = await evaluate(bidi, tab.context, `
  (function () {
    var img = document.querySelector('img[data-suid-canvas-freeze]') || document.querySelector('img');
    var r = img ? img.getBoundingClientRect() : null;
    return { img: !!img, natural: img ? img.naturalWidth + 'x' + img.naturalHeight : null,
             displayed: img ? Math.round(r.width) + 'x' + Math.round(r.height) : null,
             complete: img ? img.complete : null,
             paywallButtons: document.querySelectorAll('.rbp-sc-button').length,
             fadeLayer: !!document.querySelector('.rbp-sc-card-fade') };
  })()`).catch(e => String(e).slice(0, 140));
console.log('INDEPENDENT:', JSON.stringify(st));
const box = await evaluate(bidi, tab.context, `
  (function () { var img = document.querySelector('img'); if (!img) return null;
    var r = img.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`).catch(() => null);
if (box && box.w > 10) {
  const shot = await bidi.send('browsingContext.captureScreenshot', { context: tab.context,
    clip: { type: 'box', x: box.x, y: box.y, width: Math.min(box.w, 1280), height: Math.min(box.h, 886) } });
  writeFileSync(join(ROOT, 'research/core-recovery/horizon-extract', 'artifact-visual.png'), Buffer.from(shot.data, 'base64'));
  const png = decodePng(readFileSync(join(ROOT, 'research/core-recovery/horizon-extract', 'artifact-visual.png')));
  const d = png.data; let sat = 0, n = 0;
  for (let i = 0; i < d.length; i += 4 * 7) {
    sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); n++;
  }
  console.log('artifact visual:', png.width + 'x' + png.height, 'avgSat=' + Math.round(sat / n), '(0 = a dark/empty frame)');
}
await killFirefox(bidi);
process.exit(0);
