// Extraction Intelligence — browser adapter + orchestrator.
// Wraps the existing engines; it does not reimplement any of them.
(function () {
  if (typeof window.suidIntelligenceInitialized !== 'undefined') return;
  window.suidIntelligenceInitialized = true;
  // Firefox's isolated content-script world has TWO distinct globals: `window`
  // is the page's Xray proxy, `globalThis` is the sandbox global. Chrome (and
  // Node) have one. intelligence-core.js attaches SuidIntel to globalThis, so a
  // window-only lookup silently failed on Firefox: the orchestrator never
  // registered, the recorder dump was never requested and a recoverable WebGL
  // replay silently fell back to a static frame. Resolve from both worlds; the
  // first branch is the original behavior (identical on Chrome), the second is
  // the Firefox sandbox global — a bare reference never leaks to the page.
  const I = window.SuidIntel || (typeof SuidIntel !== 'undefined' ? SuidIntel : null);
  if (!I) { console.error('[SUID] intelligence-core not loaded'); return; }

  const EVIDENCE_KEY = 'extractionEvidence';

  function legacyRecipeHint(element, doc) {
    // Kept verbatim as a compatibility gate for the existing Depth Image recipe.
    // The general classifier/planner never uses names or paths.
    const path = (doc.location && doc.location.pathname) || '';
    return /\/depth-image(?:[/?#]|$)/i.test(path) || /depth-image/i.test(element.textContent || '');
  }

  function isIframeContext(element, win) {
    if (!win) return { frame: 'none', innerAccess: false };
    try {
      if (win.self === win.top) return { frame: 'none', innerAccess: false };
      const doc = element.ownerDocument;
      const accessible = !!(doc && doc.body);
      return { frame: accessible ? 'same-origin' : 'cross-origin', innerAccess: accessible };
    } catch (_) {
      return { frame: 'cross-origin', innerAccess: false };
    }
  }

  function gatherSignals(element, options) {
    const doc = element.ownerDocument;
    const win = doc && doc.defaultView;
    const nodes = [element, ...element.querySelectorAll('*')];
    const canvases = nodes.filter(n => n.tagName === 'CANVAS');
    const ctxInfo = isIframeContext(element, win);
    let frame = ctxInfo.frame;
    if (element.tagName === 'IFRAME' && element.hasAttribute('srcdoc')) frame = 'srcdoc';

    let cssAnimation = false, cssTransition = false;
    try {
      const w = doc.defaultView || window;
      for (const el of nodes.slice(0, 120)) {
        const cs = w.getComputedStyle(el);
        if (cs.animationName && cs.animationName !== 'none') { cssAnimation = true; break; }
        if (cs.transitionDuration && !/^0s(,\s*0s)*$/.test(cs.transitionDuration)) cssTransition = true;
      }
    } catch (_) {}

    let recordingLog = false, canvasContexts = [], shader300 = false;
    const node = doc.getElementById('__suid_webgl_recording__');
    if (node && node.textContent) {
      try {
        const data = JSON.parse(node.textContent);
        recordingLog = Array.isArray(data.log) && data.log.length > 0;
        shader300 = Array.isArray(data.log) && data.log.some(e =>
          (e.m === 'shaderSource') && String(e.a[1] || '').includes('#version 300 es'));
        if (Array.isArray(data.contexts)) canvasContexts = data.contexts.map(c => c.type).filter(Boolean);
      } catch (_) {}
    }
    if (shader300 && canvasContexts.indexOf('webgl2') === -1) canvasContexts.push('webgl2');

    const vendorMarker = canvases.some(c => c.hasAttribute('data-engine') ||
      /three|framer/i.test(String(c.getAttribute('data-engine') || '')));
    const recipeHint = legacyRecipeHint(element, doc);
    const recipeInputs = recipeHint && performance.getEntriesByType('resource')
      .some(e => e.initiatorType === 'img');

    return {
      hasComputedStyles: true,
      cssAnimation, cssTransition,
      svgNodes: nodes.filter(n => n.tagName.toLowerCase() === 'svg').length,
      canvasCount: canvases.length,
      canvasContexts,
      vendorEngineMarker: vendorMarker,
      recordingLog,
      recorderArmed: !!node,
      captureAvailable: true,
      webgl2Available: !!(window.WebGL2RenderingContext),
      recipeInputsAvailable: !!recipeInputs,
      domOverCanvas: canvases.length > 0 && nodes.some(n => n.tagName !== 'CANVAS' && n.children.length === 0 && (n.textContent || '').trim()),
      imageOverlay: nodes.some(n => n.tagName === 'IMG'),
      innerAccess: ctxInfo.innerAccess,
      canvasesInFrame: 0,
      nestedComponents: 0,
      frame,
      // Legacy signal is attached separately, never fed into classify().
      __legacyRecipeHint: recipeHint
    };
  }

  // ── Runtime validation: real probe, no fabricated evidence ───────────────────
  function runtimeProbe(html, waitMs) {
    return new Promise(resolve => {
      if (!html) return resolve({ completed: false, reason: 'no-html' });
      const probeScript = '<script>' +
        'window.__suidValidation={errors:[],replayError:null};' +
        'window.onerror=function(m){window.__suidValidation.errors.push(String(m));};' +
        'var _ce=console.error;console.error=function(){window.__suidValidation.errors.push(Array.from(arguments).map(String).join(" "));_ce.apply(console,arguments);};' +
        '</script>';
      const probed = /<head[^>]*>/i.test(html)
        ? html.replace(/<head[^>]*>/i, m => m + probeScript)
        : probeScript + html;
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:800px;opacity:0;border:0;';
      let timer = null;
      const cleanup = () => { if (timer) clearTimeout(timer); if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
      timer = setTimeout(() => {
        try {
          const w = iframe.contentWindow, d = iframe.contentDocument;
          if (!w || !d) { cleanup(); return resolve({ completed: false, reason: 'no-frame' }); }
          const v = w.__suidValidation || { errors: [], replayError: null };
          const canvas = d.querySelector('canvas[data-suid-live],canvas[data-suid-generic-replay],canvas');
          const snap = () => { try { return canvas ? canvas.toDataURL('image/png') : null; } catch (_) { return null; } };
          const first = snap();
          const readState = () => {
            const n = d.getElementById && d.getElementById('__suid_replay_state__');
            if (!n || !n.textContent) return null;
            try { return JSON.parse(n.textContent); } catch (_) { return null; }
          };
          const framesBefore = (readState() && readState().frames) || w.__suidReplayFrames || 0;
          const stateBefore = readState() ? JSON.stringify(readState().pointer) : null;
          if (canvas && stateBefore) {
            const b = canvas.getBoundingClientRect();
            canvas.dispatchEvent(new PointerEvent('pointermove', {
              clientX: b.left + b.width * 0.75, clientY: b.top + b.height * 0.7, bubbles: true }));
          }
          setTimeout(() => {
            try {
              const second = snap();
              const framesAfter = (readState() && readState().frames) || w.__suidReplayFrames || 0;
              const stateAfter = readState() ? JSON.stringify(readState().pointer) : null;
              resolve({ completed: true,
                errors: v.errors.slice(0, 8),
                replayError: w.__suidReplayError || null,
                canvasFound: !!canvas,
                framesBefore, framesAfter,
                framesAdvanced: framesAfter > framesBefore,
                framesChanged: !!(first && second && first !== second),
                pointerStateChanged: !!(stateBefore && stateAfter && stateBefore !== stateAfter),
                pointerHandler: !!canvas && /pointermove/.test(String(canvas.ownerDocument.body.innerHTML).slice(0, 500000)) });
            } catch (err) {
              resolve({ completed: false, reason: err.message });
            } finally { cleanup(); }
          }, 900);
        } catch (err) { cleanup(); resolve({ completed: false, reason: err.message }); }
      }, Math.max(600, waitMs || 1400));
      iframe.srcdoc = probed;
      document.body.appendChild(iframe);
    });
  }

  function mergeValidation(staticValidation, probe, plan) {
    const out = JSON.parse(JSON.stringify(staticValidation));
    if (!probe || !probe.completed) {
      out.runtime.evidence.push('runtime-probe-unavailable:' + (probe && probe.reason || 'unknown'));
      return out;
    }
    if (probe.framesChanged || probe.framesAdvanced) {
      out.motion.status = I.STATUS.Verified;
      out.motion.evidence.push(probe.framesAdvanced && probe.framesChanged
        ? 'runtime-frames-advanced-and-changed' : 'runtime-frame-changed');
    } else if (probe.canvasFound && !probe.framesChanged) {
      out.motion.status = I.STATUS.Static;
      out.motion.evidence.push('runtime-frame-unchanged');
    }
    if (probe.replayError || probe.errors.length) {
      out.runtime.status = I.STATUS.Failed;
      out.runtime.evidence.push(probe.replayError || probe.errors[0]);
    } else {
      out.runtime.status = I.STATUS.Verified;
      out.runtime.evidence.push('runtime-probe-clean');
    }
    if (probe.pointerStateChanged && probe.framesAdvanced) {
      out.interaction.status = I.STATUS.Verified;
      out.interaction.evidence.push('new-pointer-input-changed-override-state');
      out.interaction.evidence.push('replay-frames-continued');
    } else if (plan && plan.selected && plan.selected.strategy === I.STRATEGIES.Recipe && probe.pointerHandler) {
      out.interaction.status = I.STATUS.Partial;
      out.interaction.evidence.push('pointer-handler-present-runtime-not-driven');
    }
    return out;
  }

  function markers(html) {
    return {
      recipe: /data-suid-live=/.test(html),
      generic: /data-suid-generic-replay=/.test(html),
      frozen: /data-suid-canvas-freeze=/.test(html),
      staticFallback: /data-suid-static-fallback=/.test(html)
    };
  }

  function storeEvidence(compact) {
    try {
      chrome.storage.local.get(EVIDENCE_KEY, res => {
        const list = Array.isArray(res && res[EVIDENCE_KEY]) ? res[EVIDENCE_KEY] : [];
        list.push(compact);
        chrome.storage.local.set({ [EVIDENCE_KEY]: list.slice(-30) });
      });
    } catch (_) {}
  }

  // Evidence-only adapter read. Never influences detection, planning, validation or status.
  function takeObservability(componentId, operationId) {
    return new Promise(resolve => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) { done = true; resolve({ status: 'Disabled', reason: 'timeout', componentId, operationId }); }
      }, 1500);
      try {
        chrome.runtime.sendMessage({ action: 'suidObsTake' }, (res) => {
          if (done) return;
          done = true; clearTimeout(timer);
          if (chrome.runtime.lastError) {
            resolve({ status: 'Disabled', reason: chrome.runtime.lastError.message, componentId, operationId });
            return;
          }
          const o = res || {};
          resolve({
            status: o.status || 'Disabled', componentId, operationId,
            tabId: o.tabId || null, sessionStartedAt: o.sessionStartedAt || null,
            categories: Array.isArray(o.categories) ? o.categories : [],
            counts: o.counts || {}, capturedEventCount: Array.isArray(o.events) ? o.events.length : 0,
            evidenceItems: Array.isArray(o.events) ? o.events : [],
            serviceWorkers: Array.isArray(o.serviceWorkers) ? o.serviceWorkers : [],
            enabledDomains: Array.isArray(o.enabledDomains) ? o.enabledDomains : [],
            errors: Array.isArray(o.errors) ? o.errors.slice(0, 8) : [],
            limitations: Array.isArray(o.limitations) ? o.limitations : []
          });
        });
      } catch (err) {
        done = true; clearTimeout(timer);
        resolve({ status: 'Disabled', reason: String(err && err.message || err), componentId, operationId });
      }
    });
  }

  async function orchestrate(element, options) {
    const opts = options || {};
    const doc = element.ownerDocument;

    // Ask the MAIN-world recorder to publish its log into the shared DOM node.
    // The old harness did this manually; the real extension never did.
    // A large log (thousands of recorded WebGL calls) takes longer than a fixed
    // wait to serialize into the shared node — on Firefox the previous fixed
    // 140ms window could close before the node existed, the recorder log signal
    // was then read as absent, and a recoverable replay silently fell back to a
    // static frame. Wait for the node itself, bounded.
    try {
      doc.dispatchEvent(new CustomEvent('__suid_dump_webgl__'));
      window.postMessage({ type: '__suid_dump_webgl__' }, '*');
      const dumpDeadline = Date.now() + 2500;
      while (Date.now() < dumpDeadline) {
        if (doc.getElementById('__suid_webgl_recording__')) break;
        await new Promise(r => setTimeout(r, 50));
      }
    } catch (_) {}

    const signals = gatherSignals(element, opts);
    const detection = I.classify(signals);

    // Optional pointer calibration: only from an actual recording with pointer data.
    window.__suidPointerModel = [];
    let pointerCalibration = { status: 'Calibration Pending', sampleCount: 0, overrides: [] };
    let recordedCalls = null;
    try {
      const pNode = doc.getElementById('__suid_webgl_recording__');
      const pData = pNode && pNode.textContent ? JSON.parse(pNode.textContent) : null;
      if (pData && Array.isArray(pData.log)) recordedCalls = pData.log.length;
      // Same cross-world lookup as the intelligence core above: Firefox's
      // isolated world exposes pointer-response.js's API on the sandbox global
      // (globalThis), not on the page window. A window-only lookup silently
      // disabled pointer calibration — the replay then carried no overrides and
      // the exported component could not react to the mouse. NOTE: the local
      // alias MUST NOT be named SuidPointer — a same-named const hits the
      // temporal dead zone inside its own initializer (typeof throws).
      const pointerApi = window.SuidPointer || (typeof SuidPointer !== 'undefined' ? SuidPointer : null);
      if (pData && pData.pointers && pData.pointers.length >= 4 && pointerApi) {
        pointerCalibration = pointerApi.calibrate(pData);
        const model = pointerApi.toDispatcherModel(pointerCalibration);
        if (model && model.length) window.__suidPointerModel = model;
      }
    } catch (err) {
      pointerCalibration = { status: 'Calibration Failed', error: String(err && err.message || err), overrides: [] };
    }

    try { await new Promise(r => chrome.storage.local.set({ pointerCalibrationPending: false }, r)); } catch (_) {}
    const planOptions = { recipeHint: signals.__legacyRecipeHint,
      recipeMatch: signals.__legacyRecipeHint && signals.recipeInputsAvailable,
      pointerCalibrated: pointerCalibration.status === 'Calibration Verified',
      pointerCalibrationStatus: pointerCalibration.status };
    const plan = I.plan(detection, planOptions);

    // Existing engine call — unchanged; it reads the optional override model.
    const raw = await window.extractElementData(element);
    window.__suidPointerModel = []; // no leakage between components
    const html = raw.html || '';
    const m = markers(html);
    const staticValidation = I.validateHtml(html, detection, plan);
    const probe = opts.skipRuntimeProbe ? null : await runtimeProbe(html, opts.probeWaitMs);
    const validation = mergeValidation(staticValidation, probe, plan);

    // Capability-specific interaction status: never claim Verified without a new
    // pointer input actually changing the replayed uniform and frame.
    if (validation.interaction.status !== I.STATUS.Verified) {
      if (pointerCalibration.status === I.STATUS.Ambiguous) {
        validation.interaction.status = I.STATUS.PointerCalibrationPartial;
      } else if (pointerCalibration.status === I.STATUS.Failed || pointerCalibration.status === I.STATUS.Verified) {
        validation.interaction.status = I.STATUS.PointerRecoveryFailed;
      } else if ((pointerCalibration.overrides || []).length) {
        validation.interaction.status = I.STATUS.PointerDependencyDetected;
      }
    }

    const fallbacks = [];
    plan.rejected.forEach(r => fallbacks.push({ strategy: r.strategy, outcome: 'Rejected', reason: r.reason, failure: r.failure }));
    if (m.frozen) fallbacks.push({ strategy: I.STRATEGIES.StaticWebGL, outcome: 'Applied', reason: 'canvas freeze marker present' });
    if (probe && probe.replayError) {
      fallbacks.push({ strategy: plan.selected.strategy, outcome: 'Failed', reason: probe.replayError });
      if (m.staticFallback) fallbacks.push({ strategy: I.STRATEGIES.StaticImage,
        outcome: 'Applied', reason: 'static fallback revealed after replay error' });
    }

    const failureReasons = [];
    if (probe && probe.replayError) failureReasons.push(I.FAILURE.ReplayFailure);
    plan.rejected.filter(r => r.failure && r.strategy === plan.selected.strategy)
      .forEach(r => failureReasons.push(r.failure));
    const limitations = [].concat(detection.unknowns, plan.missingRequirements);
    if (m.generic) limitations.push('recorded replay only; new input not re-simulated');
    if (m.frozen) limitations.push('static frame; motion and interaction not recovered');
    if (detection.context.frame !== 'none' && !detection.capabilities.recordingLog)
      limitations.push('iframe document bypasses generic WebGL replay');

    const evidence = {
      htmlBytes: html.length,
      markers: m,
      detectionConfidence: detection.confidence,
      runtimeProbeCompleted: !!(probe && probe.completed),
      runtimeProbe: probe && { pointerStateChanged: probe.pointerStateChanged,
        framesChanged: probe.framesChanged, framesAdvanced: probe.framesAdvanced,
        replayError: probe.replayError, errors: probe.errors.slice(0, 3) },
      runtimeFramesAdvanced: !!(probe && probe.framesAdvanced),
      engineMode: raw.mode,
      cssInfo: raw.cssInfo || null,
      pointerCalibration: { status: pointerCalibration.status, sampleCount: pointerCalibration.sampleCount,
        overrides: (pointerCalibration.overrides || []).map(o => ({ name: o.name, program: o.program,
          comp: o.comp, status: o.status, heldOutError: o.axes && o.axes.map(a => a.heldOutError) })) },
      processorTrace: Array.isArray(raw.trace) ? raw.trace : [],
      actualRecoveryMode: m.recipe ? 'LiveRecipe' : (m.generic ? 'RecordedReplay' :
        (m.frozen || m.staticFallback ? 'StaticFrame' : (raw.mode === 'full-document' ? 'FullDocument' : 'DomCss'))),
      strategyToExecution: {
        selected: plan.selected.strategy,
        executed: Array.isArray(raw.trace) ? raw.trace.filter(t => t.status === 'completed').map(t => t.name) : [],
        applied: Array.isArray(raw.trace) ? raw.trace.filter(t => t.applied).map(t => t.name) : [],
        failed: Array.isArray(raw.trace) ? raw.trace.filter(t => t.status === 'failed').map(t => t.name) : []
      }
    };

    const operationId = 'op-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const result = I.createResult({
      componentId: 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      operationId,
      source: { url: doc.location && doc.location.href, frame: detection.context.frame },
      detection, plan,
      mode: raw.mode,
      actualRecoveryMode: evidence.actualRecoveryMode,
      html, css: raw.css || '',
      processors: Array.isArray(raw.trace) ? raw.trace.map(t => t.name + ':' + t.status)
        : Object.keys(m).filter(k => m[k]),
      fallbacks,
      validation,
      evidence,
      externalDependencies: Array.from(new Set((html.match(/https?:\/\/[^\s"'<>]+/g) || []))),
      knownLimitations: limitations.concat(raw.cssInfo && raw.cssInfo.limitations || []),
      failureReasons
    });

    result.browserObservability = await takeObservability(result.componentId, operationId);

    // Unified Component Specification (SUID-SPEC-01): an additive, read-only
    // view over what the existing engines already collected. It introduces no
    // new collection and never replaces {html, css, mode}; each fact carries
    // its source and evidence status, and observable-but-unexplained items stay
    // in unknowns/unsupported instead of becoming claims.
    try {
      const specApi = window.SuidSpec || (typeof SuidSpec !== 'undefined' ? SuidSpec : null);
      if (specApi && typeof specApi.build === 'function') {
        result.spec = specApi.build({
          componentName: (options && options.componentName) || 'Component',
          componentIdentity: (options && options.componentIdentity) || 'unknown',
          targetId: (options && options.targetId) || null,
          job: (options && options.job) || null,
          raw, detection, plan, validation,
          pointerCalibration,
          runtimeProbe: probe,
          signals: {
            recordedCalls: recordedCalls,
            recordedFrames: null
          }
        });
      }
    } catch (err) {
      console.warn('[SUID] spec build skipped:', err && err.message);
    }

    storeEvidence({
      componentId: result.componentId,
      operationId: result.operationId,
      browserObservability: { status: result.browserObservability.status,
        categories: result.browserObservability.categories, counts: result.browserObservability.counts },
      detected: detection.technologies.map(t => t.name + ':' + t.state),
      strategy: plan.selected.strategy,
      status: result.status,
      failureReasons,
      at: new Date().toISOString()
    });

    return result;
  }

  window.suidDetect = function (el) { return I.classify(gatherSignals(el)); };
  window.suidPlan = function (el) {
    const s = gatherSignals(el);
    return I.plan(I.classify(s), {
      recipeHint: s.__legacyRecipeHint,
      recipeMatch: s.__legacyRecipeHint && s.recipeInputsAvailable
    });
  };
  window.suidExtract = orchestrate;
  window.suidRuntimeProbe = runtimeProbe;
})();
