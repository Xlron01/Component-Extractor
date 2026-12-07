// Unified Component Specification (SUID-SPEC-01) — the smallest useful
// production foundation for the approved architecture. Pure module: it
// normalizes what the EXISTING engines already collected into one documented
// object. It never collects anything itself and never re-implements a
// capability; every fact carries its source and an evidence status.
//
// Evidence statuses (deliberately conservative):
//   verified    — measured by the runtime validator or counted from real data
//   inferred    — derived from the collected signals (not directly measured)
//   snapshot    — a value captured at extraction time; not guaranteed live
//   unverified  — collected but not independently checked
//   unsupported — the source exists but the platform/build cannot provide it
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SuidSpec = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SCHEMA = 'suid.spec/1';

  function fact(value, source, evidence) {
    return { value: value, source: source, evidence: evidence || 'unverified' };
  }

  function count(hay, needle) {
    if (!hay) return 0;
    const m = String(hay).match(needle);
    return m ? m.length : 0;
  }

  // ── Structure ──────────────────────────────────────────────────────────────
  function structure(raw, detection) {
    const html = raw && raw.html ? raw.html : '';
    return {
      mode: fact(raw && raw.mode ? raw.mode : 'unknown', 'extractor', 'verified'),
      bytes: fact(html.length, 'extractor', 'verified'),
      elements: fact(count(html, /<[a-zA-Z][^>]*>/g), 'extractor', 'verified'),
      shadowNodes: fact((detection && detection.shadowNodes) || 0, 'detection', 'inferred'),
      preservedScripts: fact(count(html, /<script\b[^>]*>/g), 'extractor', 'verified')
    };
  }

  // ── Styles / stylesheet evidence ───────────────────────────────────────────
  function styles(raw, detection) {
    const html = raw && raw.html ? raw.html : '';
    return {
      computedInlined: fact(count(html, /\sstyle="/g) > 0, 'extractor', 'verified'),
      stylesheetBlocks: fact(count(html, /<style[\s>]/g), 'extractor', 'verified'),
      cssVariables: fact((detection && detection.cssVariables) || [], 'detection', 'inferred'),
      keyframesRecovered: fact(/@keyframes|@-webkit-keyframes/.test(html), 'extractor', 'verified'),
      crossOriginSheetsUnread: fact((detection && detection.crossOriginSheets) || null,
        'platform', detection && detection.crossOriginSheets ? 'unsupported' : 'unverified')
    };
  }

  // ── Assets & fonts ─────────────────────────────────────────────────────────
  function assets(raw) {
    const html = raw && raw.html ? raw.html : '';
    const embedded = count(html, /data:[a-z]+\/[a-z+.-]+;base64,/g);
    return {
      embeddedDataUris: fact(embedded, 'extractor', 'verified'),
      remoteReferences: fact(count(html, /(?:src|href)="https?:\/\//g), 'extractor', 'snapshot'),
      fontsEmbedded: fact(/@font-face/.test(html), 'extractor', 'inferred')
    };
  }

  // ── Animations ─────────────────────────────────────────────────────────────
  function animations(detection, signals) {
    const recordedFrames = signals && Number.isInteger(signals.recordedFrames)
      ? signals.recordedFrames : null;
    return {
      cssAnimation: fact(!!(detection && detection.cssAnimation), 'detection', 'inferred'),
      cssTransition: fact(!!(detection && detection.cssTransition), 'detection', 'inferred'),
      recordedFrames: fact(recordedFrames, 'webgl-recorder', 'verified')
    };
  }

  // ── Observable interactions ─────────────────────────────────────────────────
  // A preserved <script> proves the CODE was carried, never that the component's
  // full behavior was understood. A pointer model proves the response surface,
  // never the underlying application state.
  function interactions(raw, calibration) {
    const html = raw && raw.html ? raw.html : '';
    const pointer = calibration && calibration.status === 'Verified' && calibration.overrides
      ? calibration.overrides.length : 0;
    return {
      preservedScripts: fact(count(html, /<script\b[^>]*>/g), 'extractor', 'verified'),
      pointerResponseSurface: fact(pointer, 'pointer-response',
        pointer > 0 ? 'verified' : 'unsupported'),
      calibrationStatus: fact(calibration ? calibration.status : 'NotAttempted',
        'pointer-response', calibration ? 'verified' : 'unverified'),
      observedTransitions: fact(null, 'runtime-probe', 'unverified')
    };
  }

  // ── Runtime dependencies ───────────────────────────────────────────────────
  function runtimeDependencies(probe) {
    const errors = probe && Array.isArray(probe.errors) ? probe.errors.length : 0;
    return {
      liveExecution: fact(false, 'architecture', 'unsupported'),
      snapshotted: fact(errors === 0 && probe && probe.completed, 'runtime-probe', 'snapshot'),
      runtimeErrors: fact(errors, 'runtime-probe', probe && probe.completed ? 'verified' : 'unverified')
    };
  }

  // ── Canvas / WebGL evidence ─────────────────────────────────────────────────
  function graphics(detection, signals, plan) {
    const contexts = (detection && detection.canvasContexts) || [];
    const strategy = (plan && plan.selected && plan.selected.strategy) || 'Unknown';
    return {
      canvasCount: fact((detection && detection.canvasCount) || 0, 'detection', 'verified'),
      contexts: fact(contexts, 'webgl-recorder', contexts.length ? 'verified' : 'unverified'),
      recordedCalls: fact(signals && Number.isInteger(signals.recordedCalls)
        ? signals.recordedCalls : null, 'webgl-recorder', 'verified'),
      strategy: fact(strategy, 'planner', 'inferred')
    };
  }

  // ── Frame context (trusted TAB identity kept separate from FRAME identity) ──
  function frame(job) {
    if (!job) return null;
    return {
      tabId: fact(job.sourceTabId, 'job-manager', 'verified'),
      tabUrl: fact(job.sourceUrl, 'job-manager', 'verified'),
      frameId: fact(job.sourceFrameId || 0, 'job-manager', 'verified'),
      frameUrl: fact(job.frameUrl || null, 'job-manager', 'verified')
    };
  }

  // ── Strategy / verification ────────────────────────────────────────────────
  function strategy(plan) {
    if (!plan) return null;
    return {
      selected: fact(plan.selected ? plan.selected.strategy : null, 'planner', 'inferred'),
      rejected: (plan.rejected || []).map(r => ({ strategy: r.strategy, reason: r.reason })),
      missingRequirements: (plan.missingRequirements || []).map(String)
    };
  }

  function verification(validation) {
    if (!validation) return null;
    const out = {};
    for (const key of ['visual', 'motion', 'interaction', 'offline', 'runtime']) {
      const v = validation[key];
      out[key] = v ? fact(v.status, 'runtime-validator',
        v.status === 'Verified' ? 'verified' : 'inferred') : null;
    }
    return out;
  }

  function unknownsAndUnsupported(detection, plan, validation, calibration) {
    const unknowns = [].concat(detection && detection.unknowns ? detection.unknowns : []);
    const unsupported = [].concat(plan && plan.missingRequirements ? plan.missingRequirements : []);
    if (validation && validation.interaction && validation.interaction.status &&
        /Recovery|NotRecovered/.test(validation.interaction.status)) {
      unknowns.push('interaction:' + validation.interaction.status);
    }
    if (calibration && calibration.status === 'Unsupported') {
      unsupported.push('pointer-response:the component does not respond to the pointer');
    }
    return { unknowns: [...new Set(unknowns)], unsupported: [...new Set(unsupported)] };
  }

  // ── Builder ────────────────────────────────────────────────────────────────
  // input: everything the existing orchestrator already produced — no new
  // collection happens here.
  function build(input) {
    const i = input || {};
    const raw = i.raw || {};
    const detection = i.detection || {};
    const plan = i.plan || {};
    const validation = i.validation || {};
    const calibration = i.pointerCalibration || null;
    const signals = i.signals || {};
    const probe = i.runtimeProbe || null;
    const unknowns = unknownsAndUnsupported(detection, plan, validation, calibration);
    return {
      schema: SCHEMA,
      component: {
        name: fact(i.componentName || 'Component', 'job-manager', 'verified'),
        identity: fact(i.componentIdentity || i.componentName || 'unknown', 'job-manager', 'verified'),
        targetId: fact(i.targetId || null, 'content-script', 'verified')
      },
      structure: structure(raw, detection),
      styles: styles(raw, detection),
      assets: assets(raw),
      animations: animations(detection, signals),
      interactions: interactions(raw, calibration),
      runtimeDependencies: runtimeDependencies(probe),
      graphics: graphics(detection, signals, plan),
      frame: frame(i.job),
      strategy: strategy(plan),
      verification: verification(validation),
      unknowns: unknowns.unknowns,
      unsupported: unknowns.unsupported
    };
  }

  return { SCHEMA, build };
});