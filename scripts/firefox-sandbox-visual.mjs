// Visual sandbox test: render data: and blob: images inside frames with the
// preview sandbox and screenshot the page — pixel analysis decides what Firefox
// actually renders (parent-side contentDocument is inaccessible for opaque
// origins, so screenshots are the only reliable evidence).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import WebSocket from 'ws';
const profile = '/tmp/opencode/firefox-port/sandbox-visual';
rmSync(profile, { recursive: true, force: true }); mkdirSync(profile, { recursive: true });
writeFileSync(profile + '/user.js', 'user_pref("xpinstall.signatures.required", false);\n');
const ff = spawn('/usr/bin/firefox', ['--profile', profile, '--remote-debugging-port', '9891', '--no-remote', 'about:blank'],
  { stdio: 'ignore', env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' } });
await new Promise(r => setTimeout(r, 10000));
const ws = new WebSocket('ws://127.0.0.1:9891/session');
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
const page = await send('browsingContext.create', { type: 'tab' });
await send('browsingContext.navigate', { context: page.context, url: 'about:blank', wait: 'complete' });
// build: three frames stacked vertically; each 300x120; frame content is either a
// data: image, a blob: image, or a plain div — inside the PREVIEW sandbox.
await ev(page.context, `
  (function () {
    // 4x4 solid RED png (base64)
    var RED = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAFElEQVR4nGP8z8DAwMDAxMDAwMAAAA4FAW3v8n0AAAAASUVORK5CYII=';
    document.body.style.margin = '0';
    function frame(kind, sandbox) {
      var f = document.createElement('iframe');
      if (sandbox) f.setAttribute('sandbox', sandbox);
      f.style.cssText = 'width:300px;height:120px;border:1px solid #333;display:block';
      var inner;
      if (kind === 'data') {
        inner = '<!doctype html><body style="margin:0;background:#111"><img src="data:image/png;base64,' + RED + '" style="width:80px;height:80px"></body>';
      } else if (kind === 'blob') {
        var bytes = Uint8Array.from(atob(RED), function (c) { return c.charCodeAt(0); });
        var url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        inner = '<!doctype html><body style="margin:0;background:#111"><img src="' + url + '" style="width:80px;height:80px"></body>';
      } else if (kind === 'cssbg') {
        inner = '<!doctype html><body style="margin:0;background:#111">' +
          '<div style="width:80px;height:80px;background:#111 url(data:image/png;base64,' + RED + ') center/cover"></div></body>';
      } else if (kind === 'cib') {
        // createImageBitmap(blob) inside the sandboxed frame, drawn to a canvas
        var bytes2 = Uint8Array.from(atob(RED), function (c) { return c.charCodeAt(0); });
        inner = '<!doctype html><body style="margin:0;background:#111"><script>' +
          'var b2 = new Blob([new Uint8Array([' + Array.from(bytes2).join(',') + '])], {type:"image/png"});' +
          'createImageBitmap(b2).then(function (bm) {' +
          '  var c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height;' +
          '  c.getContext("2d").drawImage(bm, 0, 0);' +
          '  c.style.cssText = "width:80px;height:80px;image-rendering:pixelated";' +
          '  document.body.appendChild(c); document.body.setAttribute("data-cib", "ok");' +
          '}).catch(function (e) { document.body.setAttribute("data-cib", "err:" + e.message); });' +
          '</scr' + 'ipt></body>';
      } else if (kind === 'fetchdata') {
        inner = '<!doctype html><body style="margin:0;background:#111"><script>' +
          'fetch("data:image/png;base64,' + RED + '").then(function (r) { return r.blob(); }).then(function (bl) {' +
          '  createImageBitmap(bl).then(function (bm) {' +
          '    var c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height;' +
          '    c.getContext("2d").drawImage(bm, 0, 0);' +
          '    c.style.cssText = "width:80px;height:80px";' +
          '    document.body.appendChild(c); document.body.setAttribute("data-fetch", "ok");' +
          '  }).catch(function (e) { document.body.setAttribute("data-fetch", "bm-err:" + e.message); });' +
          '}).catch(function (e) { document.body.setAttribute("data-fetch", "fetch-err:" + e.message); });' +
          '</scr' + 'ipt></body>';
      } else {
        inner = '<!doctype html><body style="margin:0;background:#111"><div style="width:80px;height:80px;background:#ff0000"></div></body>';
      }
      f.srcdoc = inner;
      document.body.appendChild(f);
      return f;
    }
    window.__frames = [
      { name: 'css-background-image-in-sandbox', el: frame('cssbg', 'allow-scripts') },
      { name: 'div-in-preview-sandbox', el: frame('div', 'allow-scripts') }
    ];
    return true;
  })()`);
await new Promise(r => setTimeout(r, 3000));
const rects = await ev(page.context, `
  window.__frames.map(function (f) {
    var r = f.el.getBoundingClientRect();
    return { name: f.name, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
  })`);
console.log(JSON.stringify(rects));
const shot = await send('browsingContext.captureScreenshot', { context: page.context });
writeFileSync('/tmp/opencode/firefox-port/sandbox-visual.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot saved: /tmp/opencode/firefox-port/sandbox-visual.png');
ff.kill(); process.exit(0);