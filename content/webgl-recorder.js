// MAIN-world recorder. Registered with runAt: 'document_start' so shader/program
// creation is captured before the page's renderer starts. The log is exposed on a
// DOM node (shared between worlds) when the isolated content script asks for it.
(function () {
  if (window.__suidRecorderReady) return;
  window.__suidRecorderReady = true;

  const S = { log: [], ids: new WeakMap(), next: 1, dumped: null,
              pointers: [], drawCount: 0 };
  window.__suidRecorderState = S;

  const id = (o) => {
    if (!o) return 0;
    if (!S.ids.has(o)) S.ids.set(o, S.next++);
    return S.ids.get(o);
  };
  // Direct evidence for the Detection Layer: which canvas got which context.
  // This does not create a context; it only observes getContext calls.
  try {
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      const ctx = origGetContext.call(this, type, ...args);
      try {
        S.contexts = S.contexts || [];
        S.contexts.push({ canvasId: id(this), type: String(type), ok: !!ctx });
      } catch (_) {}
      return ctx;
    };
  } catch (_) {}

  const b64 = (view) => {
    try {
      const u = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
      let s = '';
      for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
      return btoa(s);
    } catch (_) { return ''; }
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
    if (v && (v.tagName === 'CANVAS' || (v.constructor && /ImageBitmap/.test(v.constructor.name)))) {
      try {
        const c = document.createElement('canvas');
        c.width = v.width || 1; c.height = v.height || 1;
        c.getContext('2d').drawImage(v, 0, 0);
        return { __dataUrl: c.toDataURL('image/png') };
      } catch (_) { return { __img: 'tainted' }; }
    }
    if (t === 'object') return { __unknown: Object.prototype.toString.call(v) };
    return String(v);
  };

  const METHODS = [
    'createShader','createProgram','createBuffer','createTexture','createFramebuffer','createRenderbuffer',
    'createVertexArray','createSampler','shaderSource','compileShader','attachShader','linkProgram','useProgram',
    'deleteShader','deleteProgram','bindAttribLocation','bindBuffer','bufferData','bufferSubData','bindTexture',
    'texImage2D','texSubImage2D','texStorage2D','generateMipmap','texParameteri','texParameterf','pixelStorei',
    'activeTexture','bindSampler','samplerParameteri','bindFramebuffer','bindRenderbuffer','framebufferTexture2D',
    'framebufferRenderbuffer','drawBuffers','readBuffer','viewport','scissor','clearColor','clearDepth','clearStencil',
    'clear','enable','disable','blendFunc','blendFuncSeparate','blendEquation','blendEquationSeparate','depthFunc',
    'depthMask','colorMask','cullFace','frontFace','polygonOffset','stencilFunc','stencilOp','stencilMask','depthRange',
    'lineWidth','bindVertexArray','enableVertexAttribArray','disableVertexAttribArray','vertexAttribPointer',
    'vertexAttribDivisor','uniform1f','uniform2f','uniform3f','uniform4f','uniform1i','uniform2i','uniform3i','uniform4i',
    'uniform1fv','uniform2fv','uniform3fv','uniform4fv','uniform1iv','uniform2iv','uniform3iv','uniform4iv',
    'uniformMatrix2fv','uniformMatrix3fv','uniformMatrix4fv','uniformBlockBinding','bindBufferBase','bindBufferRange',
    'drawArrays','drawElements','drawArraysInstanced','drawElementsInstanced','getUniformLocation','getAttribLocation',
    'flush','finish'
  ];

  for (const proto of [window.WebGLRenderingContext && WebGLRenderingContext.prototype,
                       window.WebGL2RenderingContext && WebGL2RenderingContext.prototype]) {
    if (!proto) continue;
    for (const name of METHODS) {
      const orig = proto[name];
      if (typeof orig !== 'function') continue;
      proto[name] = function (...args) {
        const res = orig.apply(this, args);
        let r = null;
        if (res && typeof res === 'object' && res.constructor && /^WebGL/.test(res.constructor.name)) r = id(res);
        try {
          if (name.indexOf('draw') === 0) S.drawCount++;
          S.log.push({ m: name, a: args.map(ser), r, t: Math.round(performance.now()), draw: S.drawCount });
        } catch (_) {}
        return res;
      };
    }
  }

  // Pointer inputs are captured in the capture phase: the target may be a parent or
  // document, so spatial relation to a canvas is computed geometrically later.
  try {
    ['pointermove','pointerdown','pointerup','pointerenter','pointerleave','pointercancel']
      .forEach(type => document.addEventListener(type, (e) => {
        try {
          const canvases = Array.from(document.querySelectorAll('canvas')).map(c => {
            const b = c.getBoundingClientRect();
            return { id: id(c), x: Math.round(b.x), y: Math.round(b.y),
                     w: Math.round(b.width), h: Math.round(b.height) };
          });
          S.pointers.push({ type, clientX: Math.round(e.clientX), clientY: Math.round(e.clientY),
            pageX: Math.round(e.pageX), pageY: Math.round(e.pageY),
            t: Math.round(performance.now()), target: e.target && e.target.tagName,
            dpr: window.devicePixelRatio || 1,
            vw: window.innerWidth, vh: window.innerHeight,
            scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY),
            draw: S.drawCount, canvases });
        } catch (_) {}
      }, true));
  } catch (_) {}

  function dump() {
    if (S.dumped) return S.dumped;
    // Static-registration gate: the isolated-world recorder-gate.js marks the
    // document element 'on'/'off' once the persisted arming flag is known.
    // No attribute at all means the dynamic Chrome registration path, which is
    // armed by definition — behavior unchanged from 1.1.0.
    let gate = 'on';
    try {
      const el = document.documentElement;
      if (el && el.getAttribute) {
        const v = el.getAttribute('data-suid-recorder');
        if (v === 'off') gate = 'off';
      }
    } catch (_) { /* gate is best-effort; recording stays honest on failure */ }
    if (gate === 'off') return null;
    let node = document.getElementById('__suid_webgl_recording__');
    if (!node) {
      node = document.createElement('script');
      node.id = '__suid_webgl_recording__';
      node.type = 'application/json';
      (document.head || document.documentElement).appendChild(node);
    }
    // Additive join: setter entries keep their original shape, but gain the uniform
    // name, program id and draw index needed for causal analysis.
    const locMeta = new Map();
    for (const e of S.log) {
      if (e.m === 'getUniformLocation' && e.a && e.a[0] && typeof e.a[1] === 'string' && e.r) {
        locMeta.set(e.r, { name: e.a[1], program: e.a[0].__obj || 0 });
      }
    }
    const log = S.log.map(e => {
      if (e.m && e.m.indexOf('uniform') === 0 && e.a && e.a[0] && e.a[0].__obj) {
        const meta = locMeta.get(e.a[0].__obj);
        if (meta) return Object.assign({}, e, { uName: meta.name, program: meta.program });
      }
      return e;
    });
    node.textContent = JSON.stringify({ log, contexts: S.contexts || [],
      pointers: S.pointers || [], capturedAt: Date.now() });
    S.dumped = node.textContent;
    return S.dumped;
  }

  document.addEventListener('__suid_dump_webgl__', dump);
  window.addEventListener('message', (e) => {
    if (e && e.data && e.data.type === '__suid_dump_webgl__') dump();
  });
})();
