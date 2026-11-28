const fs = require('fs');
const d = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const mice = d.mice;
function mouseAt(t) {
  let best = null, bd = Infinity;
  for (const m of mice) { const dd = Math.abs(m[2] - t); if (dd < bd) { bd = dd; best = m; } }
  return best;
}
const series = new Map();
for (const e of d.log) {
  if (e.m !== 'uniform1f' && e.m !== 'uniform2f') continue;
  const id = e.a[0] && e.a[0].__obj;
  if (!id) continue;
  const v = e.m === 'uniform1f' ? e.a[1] : e.a[1] + ',' + e.a[2];
  if (!series.has(id)) series.set(id, []);
  series.get(id).push({ t: e.t, v, num: typeof v === 'number' ? v : null });
}
function corr(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 4) return 0;
  const ma = a.slice(0, n).reduce((s, x) => s + x, 0) / n;
  const mb = b.slice(0, n).reduce((s, x) => s + x, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; num += x * y; da += x * x; db += y * y; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
const out = [];
for (const [id, values] of series) {
  const xs = [], ys = [], vs = [];
  for (const p of values) {
    const m = mouseAt(p.t);
    if (!m || p.num === null) continue;
    xs.push(m[0]); ys.push(m[1]); vs.push(p.num);
  }
  if (vs.length < 5) continue;
  const spread = Math.max(...vs) - Math.min(...vs);
  out.push({ id, n: vs.length, spread: +spread.toFixed(5),
    cx: +corr(vs, xs).toFixed(3), cy: +corr(vs, ys).toFixed(3) });
}
out.sort((a, b) => Math.max(Math.abs(b.cx), Math.abs(b.cy)) - Math.max(Math.abs(a.cx), Math.abs(a.cy)));
console.log(JSON.stringify({ mice: mice.slice(0, 8), count: out.length, top: out.slice(0, 12) }, null, 2));
