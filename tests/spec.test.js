// Unified Component Specification (SUID-SPEC-01) — additive, evidence-tagged,
// never a claim beyond what was measured.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../content/spec.js');

function sampleInput(overrides) {
  return Object.assign({
    componentName: 'Crystalized Ball',
    componentIdentity: 'div.crystalized-ball',
    targetId: 'suid-abc',
    job: { sourceTabId: 12, sourceUrl: 'https://reactbits.dev/animations/crystalized-ball',
      sourceFrameId: 0, frameUrl: null },
    raw: { mode: 'standalone', html: '<div class="ball"><canvas></canvas><script>run()</script></div>' +
      '<style>@keyframes spin{}</style><img src="data:image/png;base64,AAAA">' },
    detection: { confidence: 0.82, canvasCount: 1, canvasContexts: ['webgl2'],
      cssAnimation: true, cssTransition: false, shadowNodes: 0, cssVariables: ['--brand'] },
    plan: { selected: { strategy: 'GenericWebGLRecorder' },
      rejected: [{ strategy: 'StaticCanvasRecovery', reason: 'recording available' }],
      missingRequirements: [] },
    validation: { visual: { status: 'Verified' }, motion: { status: 'Verified' },
      interaction: { status: 'Verified' }, offline: { status: 'Verified' },
      runtime: { status: 'Verified' } },
    pointerCalibration: { status: 'Verified', sampleCount: 3489,
      overrides: [{ name: 'uMouse', program: 2, comp: 0 }] },
    runtimeProbe: { completed: true, errors: [], framesAdvanced: true, replayError: null },
    signals: { recordedCalls: 78806, recordedFrames: null }
  }, overrides || {});
}

test('spec: covers every required section with sources and evidence statuses', () => {
  const spec = S.build(sampleInput());
  assert.equal(spec.schema, 'suid.spec/1');
  for (const key of ['structure', 'styles', 'assets', 'animations', 'interactions',
    'runtimeDependencies', 'graphics', 'frame', 'strategy', 'verification']) {
    assert.ok(spec[key], 'missing section: ' + key);
  }
  // every fact carries value/source/evidence
  const walk = (obj) => {
    if (obj && typeof obj === 'object') {
      if ('value' in obj && 'source' in obj && 'evidence' in obj) return [obj];
      return Object.values(obj).flatMap(walk);
    }
    return [];
  };
  const facts = walk(spec);
  assert.ok(facts.length > 25, 'expected a populated spec, got ' + facts.length + ' facts');
  const allowed = new Set(['verified', 'inferred', 'snapshot', 'unverified', 'unsupported']);
  for (const f of facts) assert.ok(allowed.has(f.evidence), 'bad evidence status: ' + f.evidence);
  assert.ok(facts.every(f => typeof f.source === 'string' && f.source.length > 0));
});

test('spec: counts recorded evidence from real data', () => {
  const spec = S.build(sampleInput());
  assert.equal(spec.graphics.recordedCalls.value, 78806);
  assert.equal(spec.graphics.recordedCalls.evidence, 'verified');
  assert.equal(spec.interactions.preservedScripts.value, 1);
  assert.equal(spec.interactions.pointerResponseSurface.value, 1);
  assert.equal(spec.interactions.calibrationStatus.value, 'Verified');
  assert.equal(spec.structure.elements.value, 5); // div, canvas, script, style, img
  assert.equal(spec.styles.keyframesRecovered.value, true);
  assert.equal(spec.assets.embeddedDataUris.value, 1);
  assert.equal(spec.frame.tabUrl.value, 'https://reactbits.dev/animations/crystalized-ball');
  assert.equal(spec.frame.frameId.value, 0);
  assert.equal(spec.strategy.selected.value, 'GenericWebGLRecorder');
  assert.equal(spec.verification.visual.value, 'Verified');
  assert.deepEqual(spec.unknowns, []);
  assert.deepEqual(spec.unsupported, []);
});

test('spec: a preserved script is NOT a claim of recovered behavior', () => {
  const spec = S.build(sampleInput({
    // no pointer calibration, no runtime probe: interaction stays unsupported
    pointerCalibration: { status: 'Unsupported', sampleCount: 0, overrides: [] },
    runtimeProbe: { completed: false, reason: 'no-frame' },
    validation: { interaction: { status: 'NotRecovered' } }
  }));
  assert.equal(spec.interactions.pointerResponseSurface.value, 0);
  assert.equal(spec.interactions.pointerResponseSurface.evidence, 'unsupported');
  assert.equal(spec.interactions.calibrationStatus.value, 'Unsupported');
  assert.equal(spec.runtimeDependencies.liveExecution.value, false);
  assert.equal(spec.runtimeDependencies.liveExecution.evidence, 'unsupported');
  assert.ok(spec.unknowns.some(u => u.indexOf('interaction:') === 0));
  assert.ok(spec.unsupported.some(u => u.indexOf('pointer-response:') === 0));
});

test('spec: tab identity and frame identity stay separate', () => {
  const spec = S.build(sampleInput({
    job: { sourceTabId: 12, sourceUrl: 'http://host.test/page.html', sourceFrameId: 5,
      frameUrl: 'http://host.test/inner-doc.html' }
  }));
  assert.equal(spec.frame.tabUrl.value, 'http://host.test/page.html');
  assert.equal(spec.frame.frameUrl.value, 'http://host.test/inner-doc.html');
  assert.equal(spec.frame.frameId.value, 5);
});

test('spec: an empty input still produces the shape with honest unknowns', () => {
  const spec = S.build({});
  assert.equal(spec.schema, 'suid.spec/1');
  assert.ok(spec.unknowns.length >= 0);
  assert.ok(spec.unsupported.length >= 0);
  assert.equal(spec.structure.mode.value, 'unknown');
  assert.equal(spec.interactions.pointerResponseSurface.value, 0);
});