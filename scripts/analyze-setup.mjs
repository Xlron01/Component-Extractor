// Offline analysis of the replay bundle embedded in an armed artifact: extract
// SETUP/FRAMES and answer: which texture object is bound at each texImage2D,
// and which textures are actually attached to framebuffers.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = join(ROOT, 'research/firefox-e2e/armed-webgl/profile/downloads');
const files = existsSync(srcDir) ? readdirSync(srcDir).filter(f => f.endsWith('.html')) : [];
if (!files.length) { console.error('no artifact'); process.exit(1); }
const html = readFileSync(join(srcDir, files[files.length - 1]), 'utf8');

const m = html.match(/var SETUP=(\[.*?\]), FRAMES=(\[.*?\]), IMAGES=/s);
if (!m) { console.error('arrays not found'); process.exit(1); }
const setup = JSON.parse(m[1]);
const frames = JSON.parse(m[2]);
console.log('SETUP entries:', setup.length, '| FRAMES:', frames.length,
  '| entries per frame:', frames.slice(0, 5).map(f => f.length).join(','));
// The replay's frame 0 carries everything (setup is never populated upstream).
const all = [...setup, ...(frames[0] || [])];
console.log('analyzing combined first-frame sequence:', all.length, 'entries');
var entries = all;

// Walk the setup like the replay does: track object ids for create* calls and
// the currently bound texture; report texImage2D targets and attachments.
let nextExpected = 1;
const seen = new Set();
let boundTex = null;
const stats = { texImage2D: 0, withLevel0: 0, bindTexture: 0, attach: 0 };
const attachList = [];
const problems = [];
for (const e of entries) {
  const a = e.a || [];
  if (e.m === 'createTexture') {
    // r is the id the replay will assign via the map — we approximate the
    // WeakMap order here by the recorder's own id sequence (e.r is that id).
    stats.bindTexture = stats.bindTexture; // no-op
    if (e.r) seen.add(e.r);
  } else if (e.m === 'bindTexture') {
    const t = a[1];
    boundTex = t && t.__obj !== undefined ? t.__obj : (t === null ? null : boundTex);
    stats.bindTexture++;
  } else if (e.m === 'texImage2D') {
    stats.texImage2D++;
    const hasData = a[a.length - 1] !== null && a[a.length - 1] !== undefined;
    if (!hasData) stats.withLevel0++;
    if (stats.texImage2D <= 12) {
      console.log(`texImage2D → boundTex#${boundTex} level=${a[1]} ifmt=${a[2]} ${a[3]}x${a[4]} fmt=${a[6]} type=${a[7]} data=${a.length > 8 ? (hasData ? 'yes' : 'null') : 'MISSING'}`);
    }
  } else if (e.m === 'framebufferTexture2D') {
    stats.attach++;
    const t = a[3];
    attachList.push({ attachment: a[1], tex: t && t.__obj !== undefined ? t.__obj : (t === null ? null : JSON.stringify(t)) });
  } else if (e.m === 'framebufferRenderbuffer') {
    stats.attach++;
    attachList.push({ attachment: a[1], rb: a[3] && a[3].__obj, via: 'renderbuffer' });
  }
}
console.log('counts:', JSON.stringify(stats));
console.log('attachments (unique):', JSON.stringify([...new Map(attachList.map(x => [JSON.stringify(x), x])).values()].slice(0, 12)));
// Which attached textures ever received a texImage2D while bound?
const attachedTexes = [...new Set(attachList.map(x => x.tex).filter(t => typeof t === 'number'))];
let bound = null;
const filled = new Set();
for (const e of entries) {
  const a = e.a || [];
  if (e.m === 'bindTexture') bound = a[1] && a[1].__obj !== undefined ? a[1].__obj : null;
  if (e.m === 'texImage2D' && bound !== null) filled.add(bound);
  if (e.m === 'texStorage2D' && bound !== null) filled.add(bound);
}
console.log('attached textures:', JSON.stringify(attachedTexes));
console.log('textures that received size data:', JSON.stringify([...filled].sort((x, y) => x - y)));
const empty = attachedTexes.filter(t => !filled.has(t));
console.log('ATTACHED BUT NEVER SIZED:', JSON.stringify(empty), empty.length ? '← root cause candidates' : '');