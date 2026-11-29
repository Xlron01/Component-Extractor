// Extraction Intelligence — pure core.
// Usable both as a browser content script (window.SuidIntel) and from Node tests.
// No engine details (shaders, CSS processing, image bytes) live here.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SuidIntel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STATUS = Object.freeze({
    Verified: 'Verified',
    Partial: 'Partial',
    Static: 'Static',
    Failed: 'Failed',
    Unknown: 'Unknown',
    NotTested: 'Not Tested',
    NotApplicable: 'Not Applicable',
    RequiresReload: 'Requires Reload',
    NotRecovered: 'Not Recovered',
    PointerDependencyDetected: 'Pointer Dependency Detected',
    PointerCalibrationPartial: 'Pointer Calibration Partial',
    PointerCalibrationVerified: 'Pointer Calibration Verified',
    PointerRecoveryFailed: 'Pointer Recovery Failed'
  });

  const DETECTION_STATE = Object.freeze({ Detected: 'Detected', Suspected: 'Suspected', Unknown: 'Unknown' });

  const STRATEGIES = Object.freeze({
    Recipe: 'SpecializedLiveRecipe',
    GenericReplay: 'GenericWebGLRecorder',
    PointerRecovery: 'PointerResponseRecovery',
    StaticWebGL: 'StaticWebGLRecovery',
    Iframe: 'IframeRecovery',
    DomCss: 'DomCssExtraction',
    Canvas2DStatic: 'Canvas2DStaticRecovery',
    StaticCanvas: 'StaticCanvasRecovery',
    StaticImage: 'StaticImageRecovery'
  });

  const FAILURE = Object.freeze({
    UnsupportedTechnology: 'UnsupportedTechnology',
    MissingRuntimeState: 'MissingRuntimeState',
    InaccessibleIframe: 'InaccessibleIframe',
    MissingAssets: 'MissingAssets',
    ShaderCompilationFailure: 'ShaderCompilationFailure',
    IncompleteCapture: 'IncompleteCapture',
    ReplayFailure: 'ReplayFailure',
    ExternalDependency: 'ExternalDependency',
    IncorrectTargetSelection: 'IncorrectTargetSelection',
    InsufficientEvidence: 'InsufficientEvidence',
    FrameContextBypass: 'FrameContextBypass',
    CapabilityMismatch: 'CapabilityMismatch'
  });

  function hv(v) { return v === true || v === 1 || (typeof v === 'string' && /^(true|1|yes)$/i.test(v)); }

  // ── WP-I02: Detection ────────────────────────────────────────────────────────
  // `signals` is a plain descriptor produced by a browser adapter; classify() itself
  // never reads a URL, element name, or engine output.
  function classify(signals) {
    const s = signals || {};
    const tech = [];
    const push = (name, state, confidence, evidence) => tech.push({ name, state, confidence, evidence: evidence || [] });
    const canvasCount = Number(s.canvasCount || 0);
    const contexts = Array.isArray(s.canvasContexts) ? s.canvasContexts : [];
    const frame = s.frame || 'none';
    const unknowns = [];

    push('DOM', DETECTION_STATE.Detected, 'high', ['namespace:html', 'element:present']);

    if (hv(s.cssAnimation) || hv(s.cssTransition) || hv(s.hasComputedStyles)) {
      push('CSS', DETECTION_STATE.Detected, 'high',
        [hv(s.cssAnimation) ? 'computed:animationName' : null,
         hv(s.cssTransition) ? 'computed:transitionDuration' : null,
         hv(s.hasComputedStyles) ? 'computed:styleSnapshot' : null].filter(Boolean));
      if (!hv(s.keyframesAvailable)) unknowns.push('CSS keyframes not verified (not harvested by current engine)');
    } else if (Array.isArray(s.inlineStyleProps) && s.inlineStyleProps.length) {
      push('CSS', DETECTION_STATE.Suspected, 'medium', ['inline:style-properties']);
    }

    if (Number(s.svgNodes) > 0) push('SVG', DETECTION_STATE.Detected, 'high', ['namespace:svg']);
    else if (hv(s.svgMarker)) push('SVG', DETECTION_STATE.Suspected, 'medium', ['markup:svg-string']);

    const webglObserved = contexts.includes('webgl2') || contexts.includes('webgl1');
    if (contexts.includes('2d')) push('Canvas2D', DETECTION_STATE.Detected, 'high', ['context:2d']);
    else if (canvasCount > 0 && !webglObserved) {
      push('Canvas2D', DETECTION_STATE.Suspected, 'medium', ['element:canvas', 'context:not-observed']);
      unknowns.push('canvas drawing context not observed');
    }

    if (contexts.includes('webgl2')) push('WebGL2', DETECTION_STATE.Detected, 'high', ['context:webgl2']);
    else if (hv(s.shader300)) push('WebGL2', DETECTION_STATE.Detected, 'high', ['shader:#version 300 es']);
    else if (hv(s.vendorEngineMarker) || hv(s.recordingLog)) {
      push('WebGL2', DETECTION_STATE.Suspected, 'medium',
        [hv(s.vendorEngineMarker) ? 'attribute:data-engine' : null,
         hv(s.recordingLog) ? 'recorder:log-present' : null].filter(Boolean));
    }
    if (contexts.includes('webgl1')) push('WebGL1', DETECTION_STATE.Detected, 'high', ['context:webgl1']);

    if (frame !== 'none') {
      push('Iframe', DETECTION_STATE.Detected, 'high',
        ['frame:' + frame].concat(hv(s.innerAccess) ? ['contentDocument:accessible'] : []));
      if (hv(s.innerCanvas)) unknowns.push('canvas inside iframe: painting context not observed');
    }

    const detectedCount = tech.filter(t => t.state === DETECTION_STATE.Detected).length;
    if (detectedCount >= 2) push('MixedRendering', DETECTION_STATE.Detected, 'high', ['multiple-detected-technologies']);

    const hasStructuralSignal =
      canvasCount > 0 || hv(s.cssAnimation) || hv(s.cssTransition) || hv(s.hasComputedStyles) ||
      Number(s.svgNodes) > 0 || hv(s.svgMarker) || frame !== 'none' || hv(s.recordingLog) ||
      (Array.isArray(s.inlineStyleProps) && s.inlineStyleProps.length > 0) || hv(s.vendorEngineMarker);
    if (!hasStructuralSignal) {
      push('Unknown', DETECTION_STATE.Unknown, 'low', ['insufficient-signals']);
      unknowns.push('insufficient signals for rendering technology');
    }

    return {
      technologies: tech,
      context: {
        frame,
        innerAccess: hv(s.innerAccess),
        canvasCount,
        nestedComponents: Number(s.nestedComponents || 0),
        canvasesInFrame: Number(s.canvasesInFrame || 0)
      },
      composition: {
        hasImageOverlay: hv(s.imageOverlay),
        hasDomOverCanvas: hv(s.domOverCanvas),
        multiCanvas: canvasCount > 1
      },
      capabilities: {
        recorderArmed: hv(s.recorderArmed),
        recordingLog: hv(s.recordingLog),
        captureAvailable: hv(s.captureAvailable) !== false,
        webgl2Available: hv(s.webgl2Available),
        recipeInputsAvailable: hv(s.recipeInputsAvailable)
      },
      confidence: tech.some(t => t.confidence === 'high') ? 'high' : (tech.some(t => t.confidence === 'medium') ? 'medium' : 'low'),
      unknowns: unknowns.filter((v, i, a) => a.indexOf(v) === i)
    };
  }

  function has(detection, name, state) {
    return detection.technologies.some(t => t.name === name && (!state || t.state === state));
  }

  // ── WP-I03: Deterministic strategy planner ───────────────────────────────────
  function plan(detection, options) {
    const d = detection || classify({});
    const o = options || {};
    const eligible = [];
    const rejected = [];
    const missing = [];
    const cap = d.capabilities || {};
    const ctx = d.context || {};
    const reject = (id, reason, failure) => rejected.push({ strategy: id, reason, failure: failure || null });

    // 1. Specialized recipe: needs a proven match, never selected by URL/name here.
    if (o.recipeMatch && cap.recipeInputsAvailable) {
      eligible.push({ strategy: STRATEGIES.Recipe, reason: 'recipe matched and its inputs are available',
        expected: { visual: STATUS.Verified, motion: STATUS.Verified, interaction: STATUS.Partial, offline: STATUS.Verified } });
    } else if (o.recipeHint) {
      reject(STRATEGIES.Recipe, o.recipeMissing || 'recipe inputs unavailable', FAILURE.MissingRuntimeState);
    } else {
      reject(STRATEGIES.Recipe, 'no recipe precondition matched');
    }

    // Verified calibration unlocks an interaction-aware replay strategy. It must be
    // supplied by the orchestrator; never inferred from names or URLs.
    if (o.pointerCalibrated && cap.recordingLog && ctx.frame === 'none') {
      eligible.push({ strategy: STRATEGIES.PointerRecovery,
        reason: 'verified pointer response surface available above the recorded replay',
        expected: { visual: STATUS.Verified, motion: STATUS.Verified, interaction: STATUS.Verified, offline: STATUS.Verified } });
    } else if (o.pointerCalibrationStatus === 'Calibration Ambiguous' || o.pointerCalibrationStatus === 'Calibration Failed') {
      reject(STRATEGIES.PointerRecovery, o.pointerCalibrationStatus, FAILURE.InsufficientEvidence);
    }

    const webgl2 = has(d, 'WebGL2', DETECTION_STATE.Detected);
    const webgl1 = has(d, 'WebGL1', DETECTION_STATE.Detected);
    const canvas2d = has(d, 'Canvas2D', DETECTION_STATE.Detected);
    const canvas2dSuspected = has(d, 'Canvas2D', DETECTION_STATE.Suspected);
    const iframe = has(d, 'Iframe', DETECTION_STATE.Detected);

    // 2. Generic recorder: only outside an iframe, with an actual log and WebGL2.
    if (webgl2 && ctx.frame === 'none' && cap.recordingLog && cap.webgl2Available) {
      eligible.push({ strategy: STRATEGIES.GenericReplay, reason: 'WebGL2 detected; recorder log present; top-level frame',
        expected: { visual: STATUS.Verified, motion: STATUS.Verified, interaction: STATUS.NotRecovered, offline: STATUS.Verified } });
    } else if (webgl2 && ctx.frame !== 'none') {
      reject(STRATEGIES.GenericReplay, 'frame context bypasses generic replay path', FAILURE.FrameContextBypass);
    } else if (webgl2 && !cap.recordingLog) {
      reject(STRATEGIES.GenericReplay, cap.recorderArmed ? 'recorder armed but no log for this document' : 'recorder not armed', FAILURE.MissingRuntimeState);
      missing.push('recorder log (Arm WebGL Capture + reload)');
    } else if (!webgl2) {
      reject(STRATEGIES.GenericReplay, 'WebGL2 not Detected', FAILURE.InsufficientEvidence);
    }

    // 3. Static WebGL / Canvas frame recovery.
    const canvasSuspected = canvas2dSuspected;
    if ((webgl2 || webgl1 || canvas2d || canvasSuspected) && cap.captureAvailable) {
      const staticId = webgl2 || webgl1 ? STRATEGIES.StaticWebGL
        : (canvas2d ? STRATEGIES.Canvas2DStatic : STRATEGIES.StaticCanvas);
      eligible.push({ strategy: staticId,
        reason: canvasSuspected && !canvas2d
          ? 'canvas present with unobserved context; static compositor frame is the safe recovery'
          : 'rendered canvas present; compositor frame capture available',
        expected: { visual: STATUS.Verified, motion: STATUS.Static, interaction: STATUS.NotRecovered, offline: STATUS.Verified } });
      if (canvasSuspected && !canvas2d && !cap.recordingLog && cap.recorderArmed !== true) {
        missing.push('recorder log (Arm WebGL Capture + reload)');
      }
    } else if ((webgl1 || canvas2d || canvasSuspected) && !cap.captureAvailable) {
      reject(STRATEGIES.StaticWebGL, 'canvas capture unavailable', FAILURE.CapabilityMismatch);
    }

    // 4. Context-appropriate structural paths.
    if (iframe) {
      eligible.push({ strategy: STRATEGIES.Iframe,
        reason: ctx.innerAccess ? 'same-origin iframe document accessible' : 'srcdoc iframe re-extracted via temporary frame',
        expected: { visual: STATUS.Verified, motion: STATUS.Static, interaction: STATUS.NotRecovered, offline: STATUS.Partial } });
      if (!ctx.innerAccess && ctx.frame === 'cross-origin') {
        reject(STRATEGIES.Iframe, 'cross-origin document inaccessible', FAILURE.InaccessibleIframe);
      }
    }
    if (has(d, 'DOM', DETECTION_STATE.Detected) || has(d, 'CSS', DETECTION_STATE.Detected)) {
      eligible.push({ strategy: STRATEGIES.DomCss, reason: 'DOM/CSS subtree is the structural carrier',
        expected: { visual: STATUS.Verified, motion: STATUS.NotTested, interaction: STATUS.NotTested, offline: STATUS.Partial } });
    }

    // 5. Final fallback is always available.
    eligible.push({ strategy: STRATEGIES.StaticImage, reason: 'last-resort static recovery',
      expected: { visual: STATUS.Partial, motion: STATUS.Static, interaction: STATUS.NotRecovered, offline: STATUS.Verified } });

    // Frame context outranks canvas recovery: an iframe is a document boundary,
    // not just another node in the top-level tree (see WP-EI-01 D5).
    const preferred = ctx.frame !== 'none'
      ? [STRATEGIES.Recipe, STRATEGIES.PointerRecovery, STRATEGIES.GenericReplay, STRATEGIES.Iframe,
         STRATEGIES.StaticWebGL, STRATEGIES.DomCss, STRATEGIES.Canvas2DStatic, STRATEGIES.StaticCanvas, STRATEGIES.StaticImage]
      : [STRATEGIES.Recipe, STRATEGIES.PointerRecovery, STRATEGIES.GenericReplay, STRATEGIES.StaticWebGL,
         STRATEGIES.Canvas2DStatic, STRATEGIES.StaticCanvas, STRATEGIES.Iframe, STRATEGIES.DomCss, STRATEGIES.StaticImage];
    const selected = preferred.map(id => eligible.find(e => e.strategy === id)).find(Boolean) ||
      eligible[0] || { strategy: STRATEGIES.StaticImage, reason: 'no eligible strategy', expected: {} };

    const exclusive = [STRATEGIES.Recipe, STRATEGIES.PointerRecovery, STRATEGIES.GenericReplay, STRATEGIES.StaticWebGL,
      STRATEGIES.Canvas2DStatic, STRATEGIES.StaticCanvas].filter(id => id !== selected.strategy);

    const suggestsReload = (selected.strategy === STRATEGIES.StaticWebGL ||
      selected.strategy === STRATEGIES.Canvas2DStatic || selected.strategy === STRATEGIES.StaticCanvas) &&
      ctx.canvasCount > 0 && !cap.recordingLog && cap.recorderArmed !== true;

    return {
      eligible, selected, rejected, missingRequirements: missing,
      exclusiveWith: exclusive,
      selectionReason: selected.reason,
      expectedRecovery: selected.expected || {},
      requiresReload: suggestsReload,
      deterministic: true
    };
  }

  // ── WP-I01: Unified result schema ────────────────────────────────────────────
  function createResult(input) {
    const i = input || {};
    const detection = i.detection || classify({});
    const strategy = i.plan || plan(detection, i.planOptions || {});
    const validation = i.validation || {
      visual: { status: STATUS.NotTested, evidence: [] },
      motion: { status: STATUS.NotTested, evidence: [] },
      interaction: { status: STATUS.NotTested, evidence: [] },
      offline: { status: STATUS.NotTested, evidence: [] },
      runtime: { status: STATUS.NotTested, evidence: [] }
    };
    const statuses = ['visual', 'motion', 'interaction', 'offline', 'runtime']
      .map(k => (validation[k] && validation[k].status) || STATUS.NotTested);
    let component = STATUS.Partial;
    if (statuses.includes(STATUS.Failed)) component = STATUS.Failed;
    else if (strategy.requiresReload) component = STATUS.RequiresReload;
    else if (statuses.filter(s => s !== STATUS.Static && s !== STATUS.NotRecovered).every(s => s === STATUS.Verified)) component = STATUS.Verified;
    else if (validation.motion && validation.motion.status === STATUS.Static &&
      !/LiveRecipe|RecordedReplay/.test(i.actualRecoveryMode || '')) component = STATUS.Static;

    return {
      schemaVersion: 1,
      componentId: i.componentId || ('c-' + Date.now().toString(36)),
      operationId: i.operationId || ('op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)),
      source: i.source || {},
      detection,
      strategy,
      actualRecoveryMode: i.actualRecoveryMode || 'Unknown',
      execution: {
        engineMode: i.mode || 'unknown',
        processors: Array.isArray(i.processors) ? i.processors : [],
        completedAt: new Date().toISOString()
      },
      fallbacksAttempted: Array.isArray(i.fallbacks) ? i.fallbacks : [],
      status: {
        component,
        visual: (validation.visual || {}).status || STATUS.NotTested,
        motion: (validation.motion || {}).status || STATUS.NotTested,
        interaction: (validation.interaction || {}).status || STATUS.NotTested,
        offline: (validation.offline || {}).status || STATUS.NotTested,
        runtime: (validation.runtime || {}).status || STATUS.NotTested
      },
      capabilities: validation,
      externalDependencies: Array.isArray(i.externalDependencies) ? i.externalDependencies : [],
      knownLimitations: Array.isArray(i.knownLimitations) ? i.knownLimitations : [],
      failureReasons: Array.isArray(i.failureReasons) ? i.failureReasons : [],
      evidence: i.evidence || {},
      // Backward compatibility for existing consumers of {html, css, mode}.
      html: i.html || '',
      css: i.css || '',
      mode: i.mode || 'standalone'
    };
  }

  // ── WP-I05: static validation (no rendering, never claims visual equality) ───
  function validateHtml(html, detection, plan) {
    const text = String(html || '');
    const out = {
      visual: { status: STATUS.NotTested, evidence: [] },
      motion: { status: STATUS.NotTested, evidence: [] },
      interaction: { status: STATUS.NotTested, evidence: [] },
      offline: { status: STATUS.NotTested, evidence: [] },
      runtime: { status: STATUS.NotTested, evidence: [] }
    };
    if (text.length < 120 || !/<body[\s>]/i.test(text)) {
      out.visual.status = STATUS.Failed;
      out.visual.evidence.push('empty-or-incomplete-html');
      return out;
    }
    out.visual.evidence.push('nonEmptyHtml:' + text.length);
    out.visual.evidence.push('manualReviewRequired');

    const live = (text.match(/data-suid-live=/g) || []).length;
    const generic = (text.match(/data-suid-generic-replay=/g) || []).length;
    const frozen = (text.match(/data-suid-canvas-freeze=/g) || []).length;
    const raf = /requestAnimationFrame/.test(text);
    const pointer = /addEventListener\(['"]pointermove/.test(text);

    if (live || generic) {
      out.motion.status = raf ? STATUS.Partial : STATUS.NotTested;
      out.motion.evidence.push('replay-script-present', 'runtime-frames-not-sampled');
      out.interaction.status = pointer ? STATUS.Partial : STATUS.NotRecovered;
      out.interaction.evidence.push(pointer ? 'pointer-handler-present' : 'recorded-replay-only');
    } else if (frozen) {
      out.motion.status = STATUS.Static;
      out.motion.evidence.push('static-frame-only');
      out.interaction.status = STATUS.NotRecovered;
      out.interaction.evidence.push('no-input-handler');
    }

    const externals = Array.from(new Set((text.match(/https?:\/\/[^\s"'<>]+/g) || [])
      .filter(u => !u.startsWith('data:'))));
    out.offline.evidence.push(externals.length ? 'externalReferences:' + externals.length : 'noExternalReferencesInHtml');
    out.offline.status = externals.length ? STATUS.Partial : STATUS.Verified;
    out.runtime.evidence.push('no-in-page-runtime-probe');
    return out;
  }

  return {
    STATUS, DETECTION_STATE, STRATEGIES, FAILURE,
    classify, plan, createResult, validateHtml
  };
});
