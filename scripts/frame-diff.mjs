// Pixel-diff analyzer for interaction frames: proves (or refutes) that the
// DOWNLOADED component reacts to the mouse.
//   node scripts/frame-diff.mjs <A.png> <B.png> [C.png ...]
// Prints: changed fraction, distinct color count (does the frame paint at all?).
import { readFileSync } from 'node:fs';
import { decodePng } from './lib/png.mjs';

const files = process.argv.slice(2);
if (files.length < 2) {
  console.error('usage: node scripts/frame-diff.mjs A.png B.png [C.png...]');
  process.exit(2);
}

function profile(file) {
  const png = decodePng(readFileSync(file));
  const ch = png.channels;
  const colors = new Set();
  for (let i = 0; i < png.data.length; i += 4 * 37) { // sparse sample
    colors.add(`${png.data[i]},${png.data[i + 1]},${png.data[i + 2]}`);
  }
  return { png, colors };
}

let prev = profile(files[0]);
console.log(`base ${files[0]} (${prev.png.width}x${prev.png.height}) colors=${prev.colors.size}`);
for (let i = 1; i < files.length; i++) {
  const cur = profile(files[i]);
  const a = prev.png.data, b = cur.png.data;
  const n = Math.min(a.length, b.length);
  let changed = 0, total = 0, maxDelta = 0;
  for (let p = 0; p < n; p += 4 * 13) { // sparse sample for speed
    total++;
    const d = Math.abs(a[p] - b[p]) + Math.abs(a[p + 1] - b[p + 1]) + Math.abs(a[p + 2] - b[p + 2]);
    if (d > 12) changed++;
    if (d > maxDelta) maxDelta = d;
  }
  const frac = +(changed / total).toFixed(4);
  console.log(`${files[i - 1]} -> ${files[i]}: changed=${frac} (${(frac * 100).toFixed(2)}%) maxDelta=${maxDelta} colors=${cur.colors.size} | VERDICT: ${frac > 0.002 ? 'REACTS to pointer' : 'NO interaction detected'}`);
  prev = cur;
}