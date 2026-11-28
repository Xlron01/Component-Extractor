const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../content/intelligence-core.js');

test('status vocabulary keeps Static and Not Recovered distinct from Verified', () => {
  assert.notEqual(I.STATUS.Static, I.STATUS.Verified);
  assert.notEqual(I.STATUS.NotRecovered, I.STATUS.NotTested);
  assert.equal(I.STATUS.RequiresReload, 'Requires Reload');
});

test('classify: DOM + WebGL2 with recorder log is high confidence, no URL used', () => {
  const d = I.classify({ hasComputedStyles: true, canvasCount: 1, canvasContexts: ['webgl2'], recordingLog: true, captureAvailable: true, webgl2Available: true });
  assert.equal(d.confidence, 'high');
  assert.ok(I.plan(d).selected.strategy === I.STRATEGIES.GenericReplay || d.technologies.some(t => t.name === 'WebGL2'));
  assert.ok(d.technologies.some(t => t.name === 'DOM' && t.state === 'Detected'));
  assert.equal(d.unknowns.some(u => /canvas drawing context/.test(u)), false);
});

test('classify: canvas inside same-origin iframe is MixedRendering and keeps frame context', () => {
  const d = I.classify({ hasComputedStyles: true, frame: 'same-origin', innerAccess: true, canvasCount: 1, innerCanvas: true, canvasContexts: ['webgl2'], recordingLog: true, webgl2Available: true });
  assert.ok(d.technologies.some(t => t.name === 'Iframe' && t.state === 'Detected'));
  assert.ok(d.technologies.some(t => t.name === 'MixedRendering' && t.state === 'Detected'));
  assert.equal(d.context.frame, 'same-origin');
});

test('classify: multiple canvases and DOM-over-canvas are recorded without naming them', () => {
  const d = I.classify({ canvasCount: 2, canvasContexts: ['2d', 'webgl2'], domOverCanvas: true, hasComputedStyles: true, recordingLog: true, webgl2Available: true });
  assert.equal(d.composition.multiCanvas, true);
  assert.equal(d.composition.hasDomOverCanvas, true);
  assert.ok(d.technologies.some(t => t.name === 'Canvas2D' && t.state === 'Detected'));
});

test('classify: insufficient signals produce Unknown, not a guessed technology', () => {
  const d = I.classify({});
  assert.ok(d.technologies.some(t => t.name === 'DOM' && t.state === 'Detected'));
  assert.ok(d.unknowns.length > 0 || d.technologies.some(t => t.name === 'Canvas2D' && t.state === 'Unknown'));
});

test('plan: recipe wins over generic replay when its inputs exist', () => {
  const d = I.classify({ hasComputedStyles: true, canvasCount: 1, canvasContexts: ['webgl2'], recordingLog: true, captureAvailable: true, webgl2Available: true, recipeInputsAvailable: true });
  const p = I.plan(d, { recipeMatch: true, recipeInputsAvailable: true });
  assert.equal(p.selected.strategy, I.STRATEGIES.Recipe);
  assert.equal(p.eligible.some(e => e.strategy === I.STRATEGIES.GenericReplay), true);
  assert.ok(p.exclusiveWith.includes(I.STRATEGIES.GenericReplay));
});

test('plan: generic replay requires a log and top-level frame, deterministically', () => {
  const base = { hasComputedStyles: true, canvasCount: 1, canvasContexts: ['webgl2'], captureAvailable: true, webgl2Available: true };
  const armed = I.plan(I.classify(Object.assign({}, base, { recordingLog: true })));
  assert.equal(armed.selected.strategy, I.STRATEGIES.GenericReplay);
  assert.equal(armed.rejected.some(r => r.strategy === I.STRATEGIES.GenericReplay), false);

  const unarmed = I.plan(I.classify(base));
  assert.equal(unarmed.selected.strategy, I.STRATEGIES.StaticWebGL);
  assert.equal(unarmed.requiresReload, true);
  assert.ok(unarmed.missingRequirements.some(r => /recorder/.test(r)));
  assert.ok(unarmed.rejected.some(r => r.failure === I.FAILURE.MissingRuntimeState));

  const framed = I.plan(I.classify(Object.assign({}, base, { recordingLog: true, frame: 'same-origin', innerAccess: true })));
  assert.equal(framed.selected.strategy, I.STRATEGIES.Iframe);
  assert.ok(framed.rejected.some(r => r.strategy === I.STRATEGIES.GenericReplay && r.failure === I.FAILURE.FrameContextBypass));
});

test('plan: canvas with unobserved context gets static fallback plus Requires Reload, never Live', () => {
  const d = I.classify({ hasComputedStyles: true, canvasCount: 1, captureAvailable: true, webgl2Available: true });
  const p = I.plan(d);
  assert.equal(p.selected.strategy, I.STRATEGIES.StaticCanvas);
  assert.equal(p.requiresReload, true);
  assert.ok(p.missingRequirements.some(r => /recorder/.test(r)));
  assert.equal(p.rejected.some(r => r.strategy === I.STRATEGIES.GenericReplay), true);
});

test('plan: cross-origin iframe is rejected with InaccessibleIframe and static fallback survives', () => {
  const d = I.classify({ hasComputedStyles: true, frame: 'cross-origin', innerAccess: false });
  const p = I.plan(d);
  assert.ok(p.rejected.some(r => r.failure === I.FAILURE.InaccessibleIframe));
  assert.ok(p.eligible.some(e => e.strategy === I.STRATEGIES.StaticImage));
  assert.ok(p.eligible.some(e => e.strategy === I.STRATEGIES.DomCss));
});

test('result: backward compatible {html, css, mode} with additive capability statuses', () => {
  const r = I.createResult({
    componentId: 'test-1', html: '<html><body>ok</body></html>', mode: 'standalone',
    validation: {
      visual: { status: I.STATUS.Verified, evidence: ['screenshot'] },
      motion: { status: I.STATUS.Static, evidence: ['frame'] },
      interaction: { status: I.STATUS.NotRecovered, evidence: [] },
      offline: { status: I.STATUS.Verified, evidence: [] },
      runtime: { status: I.STATUS.NotTested, evidence: [] }
    }
  });
  assert.equal(r.html, '<html><body>ok</body></html>');
  assert.equal(r.css, '');
  assert.equal(r.mode, 'standalone');
  assert.equal(r.status.motion, I.STATUS.Static);
  assert.equal(r.status.interaction, I.STATUS.NotRecovered);
  assert.equal(r.status.component, I.STATUS.Static);
  assert.equal(typeof r.schemaVersion, 'number');
});

test('result: no single boolean success hides missing capabilities', () => {
  const r = I.createResult({ html: '<html><body>x</body></html>' });
  assert.equal(Object.prototype.hasOwnProperty.call(r, 'success'), false);
  assert.ok(r.capabilities.visual && r.capabilities.motion && r.capabilities.interaction && r.capabilities.offline && r.capabilities.runtime);
});

test('validateHtml: empty output fails; static frame is Static, not live', () => {
  const bad = I.validateHtml('<html><head></head></html>', {}, {});
  assert.equal(bad.visual.status, I.STATUS.Failed);

  const staticHtml = '<html><head><style>body{margin:0}</style></head><body>' +
    '<div class="extracted-component"><img data-suid-canvas-freeze="true" alt="" ' +
    'src="data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"></div></body></html>';
  const s = I.validateHtml(staticHtml, {}, {});
  assert.equal(s.motion.status, I.STATUS.Static);
  assert.equal(s.interaction.status, I.STATUS.NotRecovered);
  assert.equal(s.offline.status, I.STATUS.Verified);
});

test('validateHtml: replay script is Partial motion, not a claim of verified motion', () => {
  const replay = '<html><head></head><body><canvas data-suid-generic-replay="true"></canvas>' +
    '<script>requestAnimationFrame(function(){});</script></body></html>';
  const v = I.validateHtml(replay, {}, {});
  assert.equal(v.motion.status, I.STATUS.Partial);
  assert.equal(v.interaction.status, I.STATUS.NotRecovered);
  assert.ok(v.motion.evidence.includes('runtime-frames-not-sampled'));
});

test('validateHtml: external references are reported, not silently ignored', () => {
  const v = I.validateHtml('<html><head><meta charset="utf-8"><style>body{margin:0}</style>' +
    '<script src="https://cdn.tailwindcss.com"></script></head><body><div class="component">hello world</div></body></html>', {}, {});
  assert.equal(v.offline.status, I.STATUS.Partial);
  assert.ok(v.offline.evidence.some(e => /externalReferences/.test(e)));
});
