const { chromium } = require('playwright');
const crypto = require('crypto');
const file = process.argv[2];
const pref = process.argv[3] || 'replay';
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  await p.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/' + file, { waitUntil: 'load', timeout: 30000 });
  await p.waitForTimeout(1500);
  const h = x => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16);
  const s1 = await p.screenshot({ path: pref + '1.png' });
  const f1 = await p.evaluate(() => window.__frames || 0);
  await p.waitForTimeout(1200);
  const s2 = await p.screenshot({ path: pref + '2.png' });
  const f2 = await p.evaluate(() => window.__frames || 0);
  console.log(JSON.stringify({ f1, f2, framesTotal: await p.evaluate(() => window.__frameCount || 0),
    h1: h(s1), h2: h(s2), animated: h(s1) !== h(s2), errors: errors.slice(0, 5) }, null, 2));
  await b.close();
})().catch(e => { console.error('FATAL: ' + e.stack); process.exit(1); });
