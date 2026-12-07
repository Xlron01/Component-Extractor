if (typeof window.suidInspectorInitialized === 'undefined') {
window.suidInspectorInitialized = true;

let isInspectorActive = false;
let hoveredElement = null;

// Queue-backed selection (started by background `suidSelectComponent`).
// The existing popup toggle leaves queueMode false and keeps the direct
// window.suidExtract path used by harnesses unchanged.
let queueMode = false;
let selectionTabId = null;

// ── Central deactivation — the ONLY place that kills the inspector ────────────
function deactivateInspector() {
  isInspectorActive = false;
  queueMode = false;
  document.removeEventListener('mouseover', handleMouseOver, true);
  document.removeEventListener('mouseout',  handleMouseOut,  true);
  document.removeEventListener('click',     handleClick,     true);
  document.body.style.removeProperty('cursor');
  clearHover();
}

// ── Listen for MAIN-world CustomEvent broadcast (fired by background.js) ──────
document.addEventListener('__suid_deactivate__', deactivateInspector);

// ── Queue-backed extraction helpers ───────────────────────────────────────────
// Firefox suspends the non-persistent background after a short idle window; a
// message sent while it is down fails with "Receiving end does not exist" and
// the restarted page answers the retry. Chrome answers the first attempt, so
// the retry is inert there. Losing the enqueue here would silently drop the
// whole extraction (the queue toast would lie), so retrying matters.
function postToBackground(message, attempt) {
  return new Promise(resolve => {
    const retry = err => {
      const msg = String(err && err.message || err || '');
      if ((attempt || 1) < 3 && /receiving end does not exist/i.test(msg)) {
        setTimeout(() => postToBackground(message, (attempt || 1) + 1).then(resolve), 700);
        return true;
      }
      return false;
    };
    try {
      const maybe = chrome.runtime.sendMessage(message, response => {
        const lastErr = chrome.runtime && chrome.runtime.lastError;
        if (lastErr) {
          if (retry(lastErr.message)) return;
          resolve({ success: false, error: lastErr.message });
          return;
        }
        resolve(response || { success: true });
      });
      if (maybe && typeof maybe.then === 'function') {
        maybe.then(response => resolve(response || { success: true }))
          .catch(err => { if (!retry(err)) resolve({ success: false }); });
      }
    } catch (err) { if (!retry(err)) resolve({ success: false }); }
  });
}

// Stable per-element handle: re-clicking the same element reuses the id.
function assignTargetId(element) {
  const existing = element.getAttribute && element.getAttribute('data-suid-target-id');
  if (existing) return existing;
  const id = 'suid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  element.setAttribute('data-suid-target-id', id);
  return id;
}

function describeComponent(element) {
  const tag = (element.tagName || 'div').toLowerCase();
  const id = element.id ? '#' + element.id : '';
  const classes = (typeof element.className === 'string' && element.className.trim())
    ? '.' + element.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
  return tag + id + classes;
}

function componentIdentity(element) {
  const parts = [];
  let node = element;
  for (let depth = 0; node && node.tagName && depth < 8; depth++) {
    const parent = node.parentNode;
    let index = 0;
    if (parent && parent.children) {
      for (let i = 0; i < parent.children.length; i++) {
        if (parent.children[i] === node) { index = i; break; }
      }
    }
    parts.unshift(node.tagName.toLowerCase() + (node.id ? '#' + node.id : '') + '[' + index + ']');
    node = node.parentElement;
  }
  return parts.join('>');
}

function findTargetById(targetId) {
  if (!targetId) return null;
  const candidates = document.querySelectorAll('[data-suid-target-id]');
  for (const element of candidates) {
    if (element.getAttribute('data-suid-target-id') === targetId) return element;
  }
  return null;
}

// ── Extraction root resolution (BUGFIX-IFRAME-IDENTITY-01) ────────────────────
// Historical behavior: selecting an IFRAME extracts its CONTENT (srcdoc is
// materialized; same-origin frames are read from contentDocument). The queued
// flow previously extracted the iframe element itself — an empty shell. One
// resolver is used by both the legacy click path and the queued job path.
async function resolveExtractionRoot(target) {
  const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
  if (tag !== 'iframe') return { element: target, cleanup: null };

  if (target.hasAttribute('srcdoc')) {
    const srcdoc = target.getAttribute('srcdoc') || '';
    const tmpFrame = document.createElement('iframe');
    tmpFrame.style.cssText =
      'position:fixed;width:1280px;height:800px;opacity:0;pointer-events:none;z-index:-9999;top:0;left:0;';
    tmpFrame.srcdoc = srcdoc;
    document.body.appendChild(tmpFrame);
    await new Promise(resolve => {
      tmpFrame.addEventListener('load', resolve, { once: true });
      setTimeout(resolve, 2500); // a hidden srcdoc frame may never fire load
    });
    try {
      const inner = tmpFrame.contentDocument && tmpFrame.contentDocument.body;
      if (inner) {
        const firstReal = inner.children.length === 1 && inner.firstElementChild.tagName !== 'SCRIPT'
          ? inner.firstElementChild : inner;
        // keep the frame alive until extraction finished: clone now, remove later
        return { element: firstReal, cleanup: () => tmpFrame.remove() };
      }
    } catch (_) { /* cross-origin materialization — fall through */ }
    tmpFrame.remove();
    return { element: target, cleanup: null };
  }

  try {
    const inner = target.contentDocument && target.contentDocument.body;
    if (inner) return { element: inner.firstElementChild || inner, cleanup: null };
  } catch (_) { /* cross-origin iframe — cannot access */ }
  return { element: target, cleanup: null };
}

async function runQueuedJob(operationId, targetId) {
  postToBackground({ action: 'suidJobProgress', operationId, status: 'Validating' });
  const target = findTargetById(targetId);
  if (!target) {
    await postToBackground({ action: 'suidJobResult', operationId,
      status: 'Failed', error: 'Target element no longer present in the source tab' });
    return;
  }
  let cleanup = null;
  try {
    const resolved = await resolveExtractionRoot(target);
    cleanup = resolved.cleanup;
    const data = await runExtraction(resolved.element);
    await postToBackground({
      action: 'suidJobResult', operationId, result: data,
      evidence: data && data.evidence ? data.evidence : null
    });
    showToast('✅ Component extracted and saved to the queue.');
  } catch (err) {
    await postToBackground({ action: 'suidJobResult', operationId,
      status: 'Failed', error: String(err && err.message || err) });
  } finally {
    if (cleanup) cleanup();
  }
}

// ── Listen for messages from background / popup ───────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'toggleInspector') {
    queueMode = !!(request.isActive && request.queueMode);
    if (Number.isInteger(request.tabId)) selectionTabId = request.tabId;
    if (request.isActive) {
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout',  handleMouseOut,  true);
      document.removeEventListener('click',     handleClick,     true);

      isInspectorActive = true;
      document.addEventListener('mouseover', handleMouseOver, true);
      document.addEventListener('mouseout',  handleMouseOut,  true);
      document.addEventListener('click',     handleClick,     true);
      document.body.style.cursor = 'crosshair';
      try {
        chrome.storage.local.get('pointerCalibrationPending', (r) => {
          if (r && r.pointerCalibrationPending) {
            showToast('Move the pointer across the component for ~3 seconds, then click it to extract.');
          }
        });
      } catch (_) {}
    } else {
      deactivateInspector();
    }
    sendResponse({ success: true });
    return true;
  }

  if (request.action === 'stopInspector') {
    deactivateInspector();
    sendResponse({ success: true });
    return true;
  }

  // Dispatched by the serialized background queue after a queued selection.
  if (request.action === 'suidRunJob') {
    runQueuedJob(request.operationId, request.targetId).catch(() => {});
    sendResponse({ success: true });
    return true;
  }
});

// ── Precise Element targeting — ignores transparent overlay shells & extensions ──
// A "shield" is an invisible wrapper that only forwards pointer events. Media and
// replaced elements are CONTENT even when they are transparent and childless:
// a WebGL/2D canvas is exactly that, so treating it as a shield made a direct
// canvas click fall through to the body and extract the whole page.
const CONTENT_ELEMENTS = new Set(['CANVAS', 'SVG', 'VIDEO', 'AUDIO', 'IMG', 'IFRAME', 'PICTURE']);

function isContentElement(el) {
  var tag = el && el.tagName ? el.tagName.toUpperCase() : '';
  return CONTENT_ELEMENTS.has(tag);
}

function getTargetElement(e) {
  const elements = document.elementsFromPoint(e.clientX, e.clientY);
  for (const el of elements) {
    if (el === document.body || el === document.documentElement) return el;

    // Ignore Chrome extension elements or inspector overlays
    if (el.id === '__suid_toast__' || el.tagName.toLowerCase().startsWith('plasmo-')) {
      continue;
    }

    // Never skip content elements (a canvas is not an overlay).
    if (isContentElement(el)) return el;

    const style = (el.ownerDocument.defaultView || window).getComputedStyle(el);
    const isShield =
      style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
      style.backgroundImage === 'none' &&
      el.textContent.trim() === '' &&
      el.children.length === 0;

    if (isShield) continue;
    return el;
  }
  return e.target;
}

// ── Hover handlers ────────────────────────────────────────────────────────────
function handleMouseOver(e) {
  if (!isInspectorActive) return;
  e.stopPropagation();
  const target = getTargetElement(e);
  if (hoveredElement === target) return;
  clearHover();
  hoveredElement = target;
  hoveredElement.classList.add('smart-ui-inspector-hover');
}

// ── Hover cleanup ─────────────────────────────────────────────────────────────
function handleMouseOut(e) {
  if (!isInspectorActive) return;
  clearHover();
}

function clearHover() {
  if (hoveredElement) {
    hoveredElement.classList.remove('smart-ui-inspector-hover');
    hoveredElement = null;
  }
}

// ── Toast notification ────────────────────────────────────────────────────────
function showToast(message = '✅ UI Extracted! Open extension to view.') {
  const existing = document.getElementById('__suid_toast__');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = '__suid_toast__';
  toast.textContent = message;
  toast.style.cssText = `
    position: fixed; bottom: 24px; right: 24px;
    background: #1d4ed8; color: #fff;
    padding: 12px 20px; border-radius: 10px;
    z-index: 2147483647; font-family: system-ui, sans-serif;
    font-size: 14px; font-weight: 600;
    box-shadow: 0 8px 24px rgba(0,0,0,0.25);
    pointer-events: none; opacity: 1;
    transition: opacity 0.4s ease;
  `;
  document.body.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

// ── Finish extraction: save + notify popup + STOP ALL FRAMES ──────────────────
function finishExtraction(data) {
  chrome.storage.local.set({ extractedData: data }, () => {
    showToast();
    chrome.runtime.sendMessage({ action: 'elementExtracted', data }).catch(() => {});
    chrome.runtime.sendMessage({ action: 'stopAllInspectors' }).catch(() => {});
  });
}

// ── Extraction entry point: use the intelligence orchestrator when available ──
// Falls back to the legacy engine call so older injection combinations keep working.
function runExtraction(target) {
  if (typeof window.suidExtract === 'function') return window.suidExtract(target);
  return window.extractElementData(target);
}

// ── Click handler — quarantines clicked element and isolates it ───────────────
function handleClick(e) {
  if (!isInspectorActive) return;
  e.stopPropagation();
  e.preventDefault();

  const target = getTargetElement(e);
  clearHover();
  const enqueueMode = queueMode;
  deactivateInspector();

  if (enqueueMode) {
    const targetId = assignTargetId(target);
    // Frame identity vs TAB identity (BUGFIX-IFRAME-IDENTITY-01): a selection
    // inside a frame used to send the FRAME's location as the job's sourceUrl
    // while sourceTabId stayed the tab's id. The background validates the job
    // against the live TAB url, so every frame selection failed with
    // "Source tab navigated". Only a top-level document may speak for the tab;
    // frames send their own URL separately as evidence (frameUrl), and the
    // background fills the trusted sourceUrl from the sender's tab.
    let isTopFrame = true;
    try { isTopFrame = window.self === window.top; } catch (_) { isTopFrame = true; }
    postToBackground({
      action: 'suidJobEnqueue',
      sourceTabId: selectionTabId,
      ...(isTopFrame ? { sourceUrl: location.href } : {}),
      frameUrl: location.href,
      componentName: describeComponent(target),
      componentIdentity: componentIdentity(target),
      targetId
    }).then(async response => {
      if (response && response.success === false) {
        // The extraction really did not queue: say so instead of lying.
        showToast('Could not queue the extraction: ' +
          (response.error || 'unknown error') + '. Try selecting again.', true);
        return;
      }
      await postToBackground({ action: 'suidOpenWorkspace' });
      showToast('⏳ Extraction queued…');
    });
    return;
  }

  const tag = target.tagName.toLowerCase();

  // ── Case 1: srcdoc iframe (e.g. aura.build, ui.aceternity.com) ─────────────
  // ── Case 2: same-origin live iframe ────────────────────────────────────────
  // Both share resolveExtractionRoot with the queued path (single resolver,
  // no duplicated iframe logic).
  if (tag === 'iframe') {
    resolveExtractionRoot(target).then(resolved => {
      runExtraction(resolved.element)
        .then(data => { if (resolved.cleanup) resolved.cleanup(); finishExtraction(data); })
        .catch(err => { console.error('[SUID] Extraction failed:', err); if (resolved.cleanup) resolved.cleanup(); });
    });
    return;
  }

  // ── Case 3: normal element on any website (isolates the exact element clicked) ──
  runExtraction(target)
    .then(finishExtraction)
    .catch(err => console.error('[SUID] Extraction failed:', err));
}

} // End of initialization guard
