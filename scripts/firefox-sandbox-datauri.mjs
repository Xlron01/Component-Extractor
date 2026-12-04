// Root-cause test: does a data: URL image load inside the workspace preview's
// sandbox (allow-scripts, no allow-same-origin) on Firefox? Compares the exact
// preview sandbox against a sandbox with allow-same-origin and a plain iframe.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs';
import WebSocket from 'ws';
const profile = '/tmp/opencode/firefox-port/sandbox-test';
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
writeFileSync(profile + '/user.js', 'user_pref("xpinstall.signatures.required", false);\n');
const ZIP = '/home/nullshell/Projects/restore-verify-20261202/Component-Extractor/dist/component-extractor-firefox-1.1.0.zip';
const ff = spawn('/usr/bin/firefox', ['--profile', profile, '--remote-debugging-port', '9890', '--no-remote', 'about:blank'],
  { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
await new Promise(r => setTimeout(r, 10000));
const ws = new WebSocket('ws://127.0.0.1:9890/session');
let id = 0; const pending = new Map();
ws.on('message', d => { const m = JSON.parse(d.toString()); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const i = ++id; pending.set(i, m => { if (m.type === 'success') resolve(m.result); else reject(new Error(m.error)); });
    ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); reject(new Error('timeout')); } }, 40000);
  });
}
function des(node) {
  if (!node || typeof node !== 'object') return undefined;
  switch (node.type) {
    case 'undefined': return undefined; case 'null': return null;
    case 'string': case 'number': case 'boolean': return node.value;
    case 'array': return (node.value || []).map(des);
    case 'object': { const o = {}; for (const [k, v] of node.value || []) o[k] = des(v); return o; }
    default: return node.value;
  }
}
async function ev(ctx, expr) {
  const r = await send('script.evaluate', { expression: expr, target: { context: ctx }, awaitPromise: true, userActivation: false });
  if (r.type === 'exception') throw new Error(JSON.stringify(r.exceptionDetails || {}).slice(0, 200));
  return des(r.result);
}
await send('session.new', { capabilities: {} });
await send('webExtension.install', { extensionData: { type: 'path', path: ZIP }, temporary: true });
const warm = await send('browsingContext.create', { type: 'tab' });
await send('browsingContext.navigate', { context: warm.context, url: 'about:blank', wait: 'complete' });
let uuid = null;
for (let i = 0; i < 40 && !uuid; i++) {
  await new Promise(r => setTimeout(r, 1000));
  if (existsSync(profile + '/storage/default')) for (const e of readdirSync(profile + '/storage/default')) { const m = /^moz-extension\+\+\+([0-9a-fA-F-]{36})/.exec(e); if (m) uuid = m[1]; }
}
// a 2x2 red PNG data URL as the minimal probe image
const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DAwMDAxMDAwMAAAA4FAW3v8n0AAAAASUVORK5CYII=';
const page = await send('browsingContext.create', { type: 'tab' });
await send('browsingContext.navigate', { context: page.context, url: 'about:blank', wait: 'complete' });
await ev(page.context, `
  var RED = ${JSON.stringify(RED)};
  var made = [];
  function mk(sandbox) {
    var f = document.createElement('iframe');
    if (sandbox) f.setAttribute('sandbox', sandbox);
    f.style.cssText = 'width:200px;height:100px;border:0';
    f.srcdoc = '<!doctype html><body style="margin:0"><img id="i" src="' + RED + '" style="width:50px;height:50px"><div id="t" style="width:50px;height:50px;background:#0f0">x</div></body>';
    document.body.appendChild(f);
    made.push(f);
    return f;
  }
  window.__tests = {};
  var plain = mk(null);                       window.__tests.plain = plain;
  var sb = mk('allow-scripts');               window.__tests.previewSandbox = sb;
  var sb2 = mk('allow-scripts allow-same-origin'); window.__tests.withSameOrigin = sb2;
  true`);
await new Promise(r => setTimeout(r, 3000));
const res = await ev(page.context, `
  (function () {
    function read(f) {
      try {
        var d = f.contentDocument;
        var img = d.getElementById('i');
        var t = d.getElementById('t');
        var ts = d.defaultView.getComputedStyle(t).backgroundColor;
        return { accessible: true, imgNatural: img ? img.naturalWidth : null, divBg: ts,
                 originAccess: !!d.defaultView.location.origin };
      } catch (e) { return { accessible: false, error: String(e.message).slice(0, 80) }; }
    }
    return { plain: read(window.__tests.plain), previewSandbox: read(window.__tests.previewSandbox),
             withSameOrigin: read(window.__tests.withSameOrigin) };
  })()`);
console.log('data: URL image inside each frame type:', JSON.stringify(res, null, 1));
ff.kill(); process.exit(0);