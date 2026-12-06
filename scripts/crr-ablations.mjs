// CRR ablations: measure each information source's actual contribution by
// post-processing the reconstruction artifacts (no production changes).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, prepareProfile, startSiteServer, sleep, evaluate,
  discoverUuidFromPrefs, discoverExtensionUuid, installExtension, killFirefox
} from './lib/firefox-bidi.mjs';
import { decodePng } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = join(ROOT, 'research/crr-2026-12');
const EVIDENCE = join(BASE, 'ablations');
mkdirSync(EVIDENCE, { recursive: true });
prepareProfile(EVIDENCE + '/profile');
const siteServer = await startSiteServer('/tmp/opencode/firefox-port/test-sites');
const bidi = await startFirefox(EVIDENCE + '/profile');
await bidi.send('session.new', { capabilities: {} });
await installExtension(bidi, ROOT + '/dist/component-extractor-firefox-1.1.0.zip');
await sleep(3000);

function diffFiles(a, b) {
  try {
    const pa = decodePng(readFileSync(a)), pb = decodePng(readFileSync(b));
    if (pa.width !== pb.width || pa.height !== pb.height) return { sizeMismatch: true };
    let changed = 0, total = 0;
    for (let i = 0; i < pa.data.length; i += 4 * 4) {
      total++;
      const d = Math.abs(pa.data[i] - pb.data[i]) + Math.abs(pa.data[i + 1] - pb.data[i + 1]) + Math.abs(pa.data[i + 2] - pb.data[i + 2]);
      if (d > 24) changed++;
    }
    return { changed: +(changed / total).toFixed(4) };
  } catch (e) { return { error: String(e).slice(0, 100) }; }
}

// ablated variants: name → transform
const VARIANTS = {
  'no-inline-scripts': (h) => h.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<!--script removed-->'),
  'no-style-blocks': (h) => h.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<!--style removed-->'),
  'no-computed-styles': (h) => h.replace(/\sstyle="[^"]*"/gi, ''),
  'no-data-uris': (h) => h.replace(/data:[a-z]+\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+/gi, 'data:image/png;base64,')
};

// case → which artifact, which variant, which behavioral probe
const CASES = [
  { id: 'T2-js-interactive', artifact: 'T2-js-interactive/artifact.html', variant: 'no-inline-scripts',
    inputs: [[0.25, 0.5], [0.75, 0.35]],
    probe: `(function () { var p = document.querySelector('#puck') || document.querySelector('[id]'); if (!p) return 'no-puck';
      var cs = getComputedStyle(p); return cs.left + ',' + cs.top + ',' + cs.backgroundColor; })()` },
  { id: 'T3-css-anim', artifact: 'T3-css-anim/artifact.html', variant: 'no-style-blocks',
    inputs: [[0.5, 0.5]],
    probe: `(function () { var el = document.querySelector('.card') || document.body.firstElementChild; var cs = getComputedStyle(el);
      return cs.animationName + ' | ' + cs.backgroundImage.slice(0, 30); })()` },
  { id: 'T3-css-anim-styles', artifact: 'T3-css-anim/artifact.html', variant: 'no-computed-styles',
    inputs: [[0.5, 0.5]],
    probe: `(function () { var el = document.querySelector('.card') || document.body.firstElementChild; var cs = getComputedStyle(el);
      return cs.animationName + ' | ' + cs.backgroundImage.slice(0, 30); })()` },
  { id: 'T1-dom-css-pseudo', artifact: 'T1-dom-css-pseudo/artifact.html', variant: 'no-computed-styles',
    inputs: [[0.5, 0.5]],
    probe: `(function () { var el = document.querySelector('#panel') || document.body.firstElementChild;
      var cs = getComputedStyle(el, '::after'); return 'after=' + cs.content + ' radius=' + cs.borderRadius; })()` },
  { id: 'T10-assets', artifact: 'T10-assets/artifact.html', variant: 'no-data-uris',
    inputs: [[0.5, 0.5]],
    probe: `(function () { var img = document.querySelector('#tile img') || document.querySelector('img');
      return img ? ('natural=' + img.naturalWidth + 'x' + img.naturalHeight + ' complete=' + img.complete) : 'no-img'; })()` },
  { id: 'T6b-webgl-replay', artifact: 'T6b-webgl-replay-pointer/artifact.html', variant: 'no-inline-scripts',
    inputs: [[0.2, 0.75], [0.8, 0.25]],
    probe: `(function () { var c = document.querySelector('canvas[data-suid-generic-replay]') || document.querySelector('canvas');
      var fb = document.querySelector('[data-suid-static-fallback]');
      return 'canvas=' + !!c + ' fallbackDisplay=' + (fb ? getComputedStyle(fb).display : 'none') +
             ' frames=' + (window.__suidReplayFrames || 0); })()` }
];

const summary = [];
for (const c of CASES) {
  const srcPath = join(BASE, c.artifact);
  let html;
  try { html = readFileSync(srcPath, 'utf8'); } catch (e) { console.log(`skip ${c.id}: ${e.message.slice(0, 60)}`); continue; }
  const variant = VARIANTS[c.variant](html);
  const out = join(EVIDENCE, `${c.id}--${c.variant}.html`);
  writeFileSync(out, variant);

  const tab = await bidi.send('browsingContext.create', { type: 'tab' });
  try {
    await bidi.send('browsingContext.navigate', { context: tab.context, url: 'file://' + out, wait: 'complete' });
    await sleep(5000);
    const box = await evaluate(bidi, tab.context, `
      (function () { var el = document.body.firstElementChild; if (!el) return null;
        var r = el.getBoundingClientRect();
        return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }); })()`);
    const before = await evaluate(bidi, tab.context, c.probe).catch(e => String(e).slice(0, 80));
    const shot0 = await bidi.send('browsingContext.captureScreenshot', { context: tab.context });
    writeFileSync(join(EVIDENCE, `${c.id}--${c.variant}-before.png`), Buffer.from(shot0.data, 'base64'));
    const b = box ? JSON.parse(box) : { x: 0, y: 0, w: 1280, h: 886 };
    for (const [fx, fy] of c.inputs) {
      await bidi.send('input.performActions', {
        context: tab.context,
        actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
          actions: [{ type: 'pointerMove', x: b.x + Math.round(b.w * fx), y: b.y + Math.round(b.h * fy), duration: 400 }] }]
      });
      await sleep(1400);
    }
    const after = await evaluate(bidi, tab.context, c.probe).catch(e => String(e).slice(0, 80));
    const shot1 = await bidi.send('browsingContext.captureScreenshot', { context: tab.context });
    writeFileSync(join(EVIDENCE, `${c.id}--${c.variant}-after.png`), Buffer.from(shot1.data, 'base64'));
    const selfChange = diffFiles(join(EVIDENCE, `${c.id}--${c.variant}-before.png`), join(EVIDENCE, `${c.id}--${c.variant}-after.png`));
    const vsFull = diffFiles(join(BASE, c.id.replace(/-styles|-anim$/, '') + '/artifact.png'), join(EVIDENCE, `${c.id}--${c.variant}-after.png`));
    const row = { case: c.id, variant: c.variant, before, after, selfChange, vsFull };
    summary.push(row);
    console.log(`  ${c.id} -- ${c.variant}: before=${JSON.stringify(before)} after=${JSON.stringify(after)} selfChange=${JSON.stringify(selfChange)} vsFull=${JSON.stringify(vsFull)}`);
  } catch (e) {
    console.log(`  ${c.id} -- ${c.variant}: ERROR ${String(e).slice(0, 120)}`);
  } finally {
    await bidi.send('browsingContext.close', { context: tab.context }).catch(() => {});
  }
}
writeFileSync(join(EVIDENCE, 'results.json'), JSON.stringify(summary, null, 1));
await killFirefox(bidi);
process.exit(0);