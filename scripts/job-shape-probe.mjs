// read the Horizon job record shape from the extraction profile's storage
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  startFirefox, sleep, evaluate, killFirefox
} from './lib/firefox-bidi.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EVIDENCE = join(ROOT, 'research/core-recovery/horizon-extract');
const bidi = await startFirefox(EVIDENCE);
await bidi.send('session.new', { capabilities: {} });

const tab = await bidi.send('browsingContext.create', { type: 'tab' });
await bidi.send('browsingContext.navigate', { context: tab.context, url: 'about:blank', wait: 'complete' });
await sleep(1500);
// the extension pages are reachable: find the uuid from the profile prefs
let uuid = null;
try {
  const prefs = JSON.parse(readFileSync(join(EVIDENCE, 'Default', 'Preferences'), 'utf8'));
  const sw = prefs.extensions && prefs.extensions.uuid || null;
  uuid = sw;
} catch (_) {}
// fallback: scan prefs for the extension uuid key
if (!uuid) {
  try {
    const raw = readFileSync(join(EVIDENCE, 'Default', 'Preferences'), 'utf8');
    const m = raw.match(/"extensions":\{[^}]*"uuid":"([a-f0-9-]+)"/);
    uuid = m ? m[1] : null;
  } catch (_) {}
}
uuid = uuid || 'e2238415-81e2-4ea4-9c05-d2f560969c24'; console.log('extension uuid:', uuid);
if (!uuid) { process.exit(1); }
await bidi.send('browsingContext.navigate', { context: tab.context,
  url: `moz-extension://${uuid}/popup/index.html`, wait: 'complete' });
await sleep(2500);
const shape = await evaluate(bidi, tab.context, `
  new Promise(function (resolve) {
    chrome.runtime.sendMessage({ action: 'suidJobsList' }, function (r) {
      resolve(JSON.stringify((r && r.jobs || []).slice(-1).map(function (j) {
        return { id: j.operationId, status: j.status,
                 resultKeys: j.result ? Object.keys(j.result) : null,
                 htmlLen: j.result && j.result.html ? j.result.html.length : 0,
                 mode: j.result && j.result.mode };
      })));
    });
  })`);
console.log('JOB SHAPE:', shape);
await killFirefox(bidi);
process.exit(0);
