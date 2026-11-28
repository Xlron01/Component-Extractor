const { chromium } = require('playwright');
const crypto = require('crypto');
const files = process.argv.slice(2);
const h = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
(async () => {
  const b = await chromium.launch({ headless: true });
  const out = [];
  for (const f of files) {
    const p = await b.newPage({ viewport: { width: 1200, height: 700 } });
    const blocked = [];
    await p.route('**/*', r => {
      const u = r.request().url();
      if (u.startsWith('file:') || u.startsWith('data:')) r.continue();
      else { blocked.push(u.slice(0, 60)); r.abort(); }
    });
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto('file:///' + process.cwd().replace(/\\/g, '/') + '/' + f);
    await p.waitForTimeout(1200);
    const s1 = await p.screenshot();
    await p.waitForTimeout(1000);
    const s2 = await p.screenshot();
    out.push({ file: f, frames: await p.evaluate(() => window.__frames || 0),
      animated: h(s1) !== h(s2), blockedRequests: blocked.length, errors: errors.slice(0, 3) });
    await p.close();
  }
  console.log(JSON.stringify(out, null, 2));
  await b.close();
})().catch(e => { console.error('FATAL: ' + e.stack); process.exit(1); });
