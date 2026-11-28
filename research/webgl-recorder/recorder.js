const { chromium } = require('playwright');
const fs = require('fs');

const METHODS = [
  'createShader','createProgram','createBuffer','createTexture','createFramebuffer','createRenderbuffer','createVertexArray','createSampler',
  'shaderSource','compileShader','attachShader','linkProgram','useProgram','deleteShader','deleteProgram','bindAttribLocation',
  'bindBuffer','bufferData','bufferSubData','bindTexture','texImage2D','texSubImage2D','texStorage2D','compressedTexImage2D',
  'generateMipmap','texParameteri','texParameterf','pixelStorei','activeTexture','bindSampler','samplerParameteri',
  'bindFramebuffer','bindRenderbuffer','framebufferTexture2D','framebufferRenderbuffer','drawBuffers','readBuffer',
  'viewport','scissor','clearColor','clearDepth','clearStencil','clear','enable','disable','blendFunc','blendFuncSeparate',
  'blendEquation','blendEquationSeparate','depthFunc','depthMask','colorMask','cullFace','frontFace','polygonOffset',
  'stencilFunc','stencilOp','stencilMask','depthRange','lineWidth','frontFace',
  'bindVertexArray','enableVertexAttribArray','disableVertexAttribArray','vertexAttribPointer','vertexAttribDivisor',
  'uniform1f','uniform2f','uniform3f','uniform4f','uniform1i','uniform2i','uniform3i','uniform4i',
  'uniform1fv','uniform2fv','uniform3fv','uniform4fv','uniform1iv','uniform2iv','uniform3iv','uniform4iv',
  'uniformMatrix2fv','uniformMatrix3fv','uniformMatrix4fv','uniformBlockBinding','bindBufferBase','bindBufferRange',
  'drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','drawRangeElements',
  'getUniformLocation','getAttribLocation','flush','finish'
];

const url = process.argv[2];
const out = process.argv[3] || 'recording.json';
const slug = (url.split('/').pop() || 'rec').replace(/[^a-z0-9-]/gi, '_');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript((methods) => {
    const S = window.__suidGL = { log: [], ids: new WeakMap(), next: 1, mice: [], errors: [] };
    const id = (o) => { if (!o) return 0; if (!S.ids.has(o)) S.ids.set(o, S.next++); return S.ids.get(o); };
    const b64 = (view) => {
      try {
        const u = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        let s = '';
        for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
        return btoa(s);
      } catch (e) { return ''; }
    };
    const ser = (v) => {
      if (v === null || v === undefined) return null;
      const t = typeof v;
      if (t === 'number' || t === 'string' || t === 'boolean') return v;
      if (ArrayBuffer.isView(v)) return { __buf: v.constructor.name, data: b64(v) };
      if (v instanceof ArrayBuffer) return { __buf: 'ArrayBuffer', data: b64(new Uint8Array(v)) };
      if (Array.isArray(v)) return v.map(ser);
      if (v && v.constructor && /^WebGL/.test(v.constructor.name)) return { __obj: id(v) };
      if (v && v.tagName === 'IMG') return { __img: v.currentSrc || v.src || '' };
      if (v && (v.tagName === 'CANVAS' || v.constructor && /ImageBitmap/.test(v.constructor.name))) {
        try {
          const c = document.createElement('canvas'); c.width = v.width || 1; c.height = v.height || 1;
          c.getContext('2d').drawImage(v, 0, 0);
          return { __dataUrl: c.toDataURL('image/png') };
        } catch (e) { return { __img: 'tainted' }; }
      }
      if (t === 'object') return { __unknown: Object.prototype.toString.call(v) };
      return String(v);
    };

    const protos = [];
    if (window.WebGLRenderingContext) protos.push(WebGLRenderingContext.prototype);
    if (window.WebGL2RenderingContext) protos.push(WebGL2RenderingContext.prototype);
    for (const proto of protos) {
      for (const name of methods) {
        const orig = proto[name];
        if (typeof orig !== 'function') continue;
        proto[name] = function (...args) {
          const res = orig.apply(this, args);
          let r = null;
          if (res !== undefined && res !== null && typeof res === 'object' &&
              res.constructor && /^WebGL/.test(res.constructor.name)) r = id(res);
          try {
            S.log.push({ m: name, a: args.map(ser), r, t: Math.round(performance.now()) });
          } catch (e) { S.errors.push(name + ': ' + e.message); }
          return res;
        };
      }
    }
    document.addEventListener('pointermove', (e) => {
      S.mice.push([Math.round(e.clientX), Math.round(e.clientY), Math.round(performance.now())]);
    }, true);
  }, METHODS);

  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  try { await page.waitForLoadState('networkidle', { timeout: 8000 }); } catch (_) {}
  await page.waitForTimeout(1800);
  const meta = await page.evaluate(() => {
    const c = Array.from(document.querySelectorAll('canvas')).find(x => x.width > 400);
    const r = c && c.getBoundingClientRect();
    window.__suidGL.startIndex = window.__suidGL.log.length;
    window.__suidGL.mice.length = 0;
    return { canvas: c ? { w: c.width, h: c.height } : null,
      rect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null };
  });
  await page.mouse.move(600, 420);
  await page.waitForTimeout(900);
  await page.mouse.move(1000, 560);
  await page.waitForTimeout(900);
  const data = await page.evaluate((m) => ({
    log: window.__suidGL.log, mice: window.__suidGL.mice, errors: window.__suidGL.errors,
    startIndex: window.__suidGL.startIndex, meta: m,
    images: performance.getEntriesByType('resource').filter(e => e.initiatorType === 'img').map(e => e.name)
  }), meta);
  fs.writeFileSync(out, JSON.stringify(data));
  const counts = {};
  data.log.forEach(e => counts[e.m] = (counts[e.m] || 0) + 1);
  console.log(JSON.stringify({ slug, entries: data.log.length, startIndex: data.startIndex, meta: data.meta,
    bytes: fs.statSync(out).size,
    errors: data.errors.slice(0, 5), images: data.images.slice(0, 5),
    top: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 18) }, null, 2));
  await browser.close();
})().catch(e => { console.error('FATAL: ' + e.stack); process.exit(1); });
