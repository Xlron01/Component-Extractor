// Component Extractor — Firefox E2E harness helpers (FIREFOX-PORT-01).
// Drives the installed Firefox 161 over its built-in CDP endpoint. No geckodriver.
// Lives in the repo scripts/ so the exact harness is part of the port evidence.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import WebSocket from 'ws';

export function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Choose a free TCP port for this run only — never conflict with another
// Firefox instance that may already hold the default 9222 port.
async function pickPort(base = 9333) {
  const net = await import('node:net');
  for (let port = base; port < base + 50; port++) {
    const free = await new Promise(resolve => {
      const srv = net.createServer();
      srv.once('error', () => resolve(false));
      srv.once('listening', () => srv.close(() => resolve(true)));
      srv.listen(port, '127.0.0.1');
    });
    if (free) return port;
  }
  throw new Error('no free CDP port found');
}

export async function startFirefox({ profileDir, headless = false, startUrl = 'about:blank' }) {
  rmSync(profileDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });
  const prefs = {
    'xpinstall.signatures.required': false,
    'extensions.autoDisableScopes': 0,
    'extensions.enabledScopes': 15,
    'devtools.debugger.remote-enabled': true,
    'devtools.debugger.prompt-connection': false,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.enabled': false,
    'browser.startup.homepage_override.mstone': 'ignore'
  };
  writeFileSync(join(profileDir, 'user.js'),
    Object.entries(prefs).map(([k, v]) => `user_pref("${k}", ${JSON.stringify(v)});`).join('\n') + '\n');

  const port = await pickPort();
  const args = ['--profile', profileDir, '--remote-debugging-port', String(port),
                '--no-remote', '--new-instance', startUrl];
  if (headless) args.unshift('--headless');
  const child = spawn('/usr/bin/firefox', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d.toString(); });
  const endpoint = `http://127.0.0.1:${port}`;
  let ok = false;
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(endpoint + '/json/version');
      if (r.ok) { ok = true; break; }
    } catch (_) {}
    await sleep(500);
  }
  if (!ok) throw new Error('Firefox CDP endpoint did not start: ' + stderr.slice(0, 500));
  child.__cdpEndpoint = endpoint;
  return child;
}

export async function cdpTargets(child) {
  const r = await fetch(child.__cdpEndpoint + '/json/list');
  return r.json();
}

export function cdpEndpointOf(child) { return child.__cdpEndpoint; }

export async function findTarget(predicate, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const targets = await cdpTargets();
    const found = targets.find(predicate);
    if (found) return found;
    await sleep(400);
  }
  return null;
}

export function attach(wsUrl) {
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  ws.on('message', data => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (_) { return; }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const myId = ++id;
      pending.set(myId, { resolve, reject });
      ws.send(JSON.stringify({ id: myId, method, params }));
      setTimeout(() => {
        if (pending.has(myId)) { pending.delete(myId); reject(new Error('CDP timeout: ' + method)); }
      }, 30000);
    });
  }
  return { ws, ready, send };
}

export async function evaluate(session, expression, awaitPromise = true) {
  const res = await session.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (res.exceptionDetails) {
    throw new Error('page evaluate failed: ' + JSON.stringify(res.exceptionDetails.exception || res.exceptionDetails.text));
  }
  return res.result.value;
}

// Real user input through CDP: dispatch a hardware-ish click at viewport coords.
export async function clickAt(session, x, y) {
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

// Discover the moz-extension internal UUID from profile storage dir names
// (Firefox names them moz-extension+++<uuid>^userContextId=<n>).
export function discoverExtensionUuid(profileDir) {
  const candidates = [join(profileDir, 'storage', 'default'), join(profileDir, 'storage', 'permanent'),
                      join(profileDir, 'storage')];
  for (const dir of candidates) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      const m = /^moz-extension\+\+\+([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})/.exec(entry);
      if (m) return m[1];
    }
  }
  return null;
}

export function installUnpackedAsSideload(profileDir, sourceDir, addonId, zipFile) {
  // Firefox Release sideload: drop the packaged zip into profile/extensions under
  // the Gecko ID and let the startup scanner install it (xpinstall pref relaxed).
  const extDir = join(profileDir, 'extensions');
  mkdirSync(extDir, { recursive: true });
  const dest = join(extDir, addonId + '.xpi');
  copyFileSync(zipFile, dest);
  return dest;
}

export function killFirefox(child) {
  try { child.kill('SIGTERM'); } catch (_) {}
  return new Promise(r => setTimeout(r, 1500));
}

export function openUrl(session, url) {
  return session.send('Page.navigate', { url });
}