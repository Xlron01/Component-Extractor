// Component Extractor — Firefox real-browser harness (FIREFOX-PORT-01).
// Firefox 161 exposes WebDriver BiDi on --remote-debugging-port (the legacy
// CDP HTTP endpoints no longer exist), so the harness speaks BiDi and uses
// webExtension.install to load the packaged build as a temporary add-on.
import { spawn, execSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readdirSync, existsSync, copyFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';

export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function pickPort(base = 9500) {
  const net = await import('node:net');
  for (let port = base; port < base + 100; port++) {
    const free = await new Promise(resolve => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => srv.close(() => resolve(true)));
      srv.listen(port, '127.0.0.1');
    });
    if (free) return port;
  }
  throw new Error('no free BiDi port');
}

// ── test site server (http://, because <all_urls> does not match file:// on
//    Firefox — a real platform difference recorded in the audit) ──────────────
export function startSiteServer(sitesDir, portBase = 8901) {
  const server = createServer((req, res) => {
    try {
      const rel = req.url.split('?')[0];
      const file = join(sitesDir, rel === '/' ? '/card-site.html' : rel);
      const data = readFileSync(file);
      // research fidelity: serve real content types (images/JSON), the earlier
      // text/html-for-everything behavior broke asset-dependent fixtures.
      const ext = extname(file).toLowerCase();
      const types = {
        '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2',
        '.txt': 'text/plain; charset=utf-8'
      };
      res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
      res.end(data);
    } catch (_) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise(resolve => {
    server.listen(portBase, '127.0.0.1', () => resolve(server));
  });
}

// Prepare a profile once. startFirefox() never wipes it, so sideloaded
// add-ons and their data survive across the harness's restarts.
export function prepareProfile(profileDir) {
  rmSync(profileDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, 'user.js'), [
    'user_pref("xpinstall.signatures.required", false);',
    'user_pref("extensions.autoDisableScopes", 0);',
    'user_pref("devtools.debugger.remote-enabled", true);',
    'user_pref("devtools.debugger.prompt-connection", false);',
    'user_pref("browser.download.dir", "' + profileDir.replace(/\\/g, '\\\\') + '/downloads");',
    'user_pref("browser.download.folderList", 2);',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.enabled", false);'
  ].join('\n') + '\n');
  mkdirSync(profileDir + '/downloads', { recursive: true });
}

// Last-resort cleanup: a previous harness run may have left a Firefox holding
// this exact profile. Only processes whose command line contains this profile
// path are targeted — never an unrelated Firefox session.
export function killStaleFirefoxForProfile(profileDir) {
  try {
    const out = execSync(`pgrep -f "${profileDir}" || true`).toString().trim();
    for (const pid of out.split('\n').filter(Boolean)) {
      try { process.kill(Number(pid), 'SIGKILL'); } catch (_) {}
    }
  } catch (_) { /* pgrep unavailable: proceed and let Firefox fail loudly */ }
}

export async function startFirefox(profileDir, startUrls = ['about:blank']) {
  killStaleFirefoxForProfile(profileDir);
  await sleep(500);
  const port = await pickPort();
  const args = ['--profile', profileDir, '--remote-debugging-port', String(port), '--no-remote']
    .concat(startUrls);
  // MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 lifts BiDi's "safe URL" navigation guard so
  // the harness can open the extension's own moz-extension:// pages (popup,
  // workspace) as normal tabs — the documented testing exception, equivalent to
  // the tool the Chrome E2E precedent used for chrome-extension:// pages.
  const child = spawn('/usr/bin/firefox', args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: Object.assign({}, process.env, { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' })
  });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });

  const endpoint = `ws://127.0.0.1:${port}/session`;
  let bidi = null;
  for (let i = 0; i < 40 && !bidi; i++) {
    try {
      const candidate = new BiDiClient(endpoint);
      await candidate.ready;
      bidi = candidate;
    } catch (_) { await sleep(500); }
  }
  if (!bidi) throw new Error('Firefox BiDi endpoint did not start: ' + stderr.slice(0, 400));
  bidi.firefox = child;
  bidi.port = port;
  return bidi;
}

// Permanent sideload: the packaged zip under the Gecko ID in profile/extensions
// is installed by the startup scanner on the next boot (signature check
// relaxed in the user.js prefs). Survives restarts, which the temporary BiDi
// install does not — this harness needs restart persistence evidence.
export function sideloadAddon(profileDir, zipPath, addonId = 'component-extractor@xlron01') {
  const dir = join(profileDir, 'extensions');
  mkdirSync(dir, { recursive: true });
  copyFileSync(zipPath, join(dir, addonId + '.xpi'));
  return join(dir, addonId + '.xpi');
}

// ── BiDi client ──────────────────────────────────────────────────────────────
export class BiDiClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.on('open', () => resolve());
      this.ws.on('error', reject);
    });
    this.ws.on('message', data => {
      let msg;
      try { msg = JSON.parse(data.toString()); } catch (_) { return; }
      if (msg.type === 'success' || msg.type === 'error') {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.type === 'success') p.resolve(msg.result);
        else p.reject(new Error(`${msg.error}: ${msg.message || ''}`));
      } else if (msg.type === 'event') {
        for (const h of this.handlers.get(msg.method) || []) {
          try { h(msg.params); } catch (_) {}
        }
      }
    });
  }

  on(method, handler) {
    const hs = this.handlers.get(method) || [];
    hs.push(handler);
    this.handlers.set(method, hs);
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('bidi timeout: ' + method)); }
      }, 60000);
    });
  }

  close() { try { this.ws.close(); } catch (_) {} }
}

// ── helpers ─────────────────────────────────────────────────────────────────
// BiDi returns script results as serialized "local values", not plain JS.
function deserialize(node) {
  if (!node || typeof node !== 'object') return undefined;
  switch (node.type) {
    case 'undefined': return undefined;
    case 'null': return null;
    case 'string': case 'number': case 'boolean': return node.value;
    case 'bigint': return node.value;
    case 'array': return (node.value || []).map(deserialize);
    case 'object': {
      const out = {};
      for (const [k, v] of node.value || []) out[k] = deserialize(v);
      return out;
    }
    case 'date': return new Date(node.value);
    default: return node.value;
  }
}

export async function evaluate(bidi, context, expression, awaitPromise = true) {
  const r = await bidi.send('script.evaluate', {
    expression, target: { context }, awaitPromise, userActivation: false
  });
  if (r.type === 'exception') {
    throw new Error('evaluate exception: ' + JSON.stringify(r.exceptionDetails || r.text || r));
  }
  return deserialize(r.result);
}

export async function evalJson(bidi, context, expressionFactory, awaitPromise = true) {
  // expressionFactory: function body returning a value (stringified by caller)
  return evaluate(bidi, context, expressionFactory, awaitPromise);
}

export async function clickAt(bidi, context, x, y) {
  await bidi.send('input.performActions', {
    context,
    actions: [{
      type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
      actions: [
        { type: 'pointerMove', x, y, duration: 60 },
        { type: 'pointerDown', button: 0 },
        { type: 'pause', duration: 60 },
        { type: 'pointerUp', button: 0 }
      ]
    }]
  });
}

export async function listContexts(bidi) {
  const tree = await bidi.send('browsingContext.getTree', {});
  const out = [];
  (function walk(nodes) {
    for (const n of nodes) {
      out.push({ context: n.context, url: n.url, parent: n.parent, children: n.children });
      if (n.children && n.children.length) walk(n.children);
    }
  })(tree.contexts || []);
  return out;
}

export function discoverExtensionUuid(profileDir) {
  const candidates = [profileDir + '/storage/default', profileDir + '/storage/permanent', profileDir + '/storage'];
  for (const dir of candidates) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const m = /^moz-extension\+\+\+([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/.exec(entry);
      if (m) return m[1];
    }
  }
  return null;
}

// The internal UUID is persistent per profile + Gecko ID (Firefox records it in
// extensions.webextensions.uuids), so the profile prefs are the stable source.
export function discoverUuidFromPrefs(profileDir, addonId = 'component-extractor@xlron01') {
  try {
    const prefs = readFileSync(profileDir + '/prefs.js', 'utf8');
    const m = new RegExp('"' + addonId.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + '":"([0-9a-fA-F-]{36})"').exec(prefs);
    return m ? m[1] : null;
  } catch (_) { return null; }
}

export async function installExtension(bidi, zipPath) {
  return bidi.send('webExtension.install', {
    extensionData: { type: 'path', path: zipPath },
    temporary: true
  });
}

// Runtime target picker for real sites (SPA-friendly). Used by the harness so a
// live site's own demo area is what gets extracted, whatever its class names:
// visible canvas → demo/preview container → first heading → largest visible
// child of main. Returns viewport coordinates of its centre.
export const PICK_DEMO_TARGET = `(function () {
  function visible(el) {
    var r = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    return r.width > 40 && r.height > 30 && cs.visibility !== 'hidden' && cs.display !== 'none' &&
           Number(cs.opacity) > 0.05;
  }
  // instant scroll (CSS scroll-behavior:smooth would otherwise race the click)
  function centerOn(el) {
    try { document.documentElement.style.scrollBehavior = 'auto'; } catch (_) {}
    var top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, Math.round(top - window.innerHeight / 2)));
    return el.getBoundingClientRect();
  }
  var order = ['canvas:not([width="16"])', '[class*="demo" i]', '[class*="preview" i]',
               'main h1, main h2', 'main [class*="card" i]', 'main section', 'main > div'];
  var main = document.querySelector('main') || document.body;
  for (var i = 0; i < order.length; i++) {
    var els = Array.prototype.slice.call(main.querySelectorAll(order[i])).filter(visible);
    if (els.length) {
      var el = els[Math.floor(els.length / 2)] || els[0];
      var rr = centerOn(el);
      if (rr.y < 0 || rr.bottom > window.innerHeight || rr.y + rr.height / 2 > window.innerHeight - 8) {
        rr = centerOn(el);
      }
      return { sel: order[i], tag: el.tagName.toLowerCase(),
               x: Math.round(Math.min(window.innerWidth - 4, Math.max(4, rr.x + rr.width / 2))),
               y: Math.round(Math.min(window.innerHeight - 4, Math.max(4, rr.y + rr.height / 2))) };
    }
  }
  var kids = Array.prototype.slice.call(main.children).filter(visible);
  if (kids.length) {
    var k = kids[0];
    var kr = centerOn(k);
    return { sel: 'main-child', tag: k.tagName.toLowerCase(),
             x: Math.round(kr.x + kr.width / 2), y: Math.round(kr.y + kr.height / 2) };
  }
  return null;
})()`;

export function killFirefox(bidi) {
  try { bidi.firefox.kill('SIGTERM'); } catch (_) {}
  bidi.close();
  return sleep(1200);
}