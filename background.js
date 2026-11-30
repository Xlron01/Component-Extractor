importScripts('background/observability.js');

chrome.runtime.onInstalled.addListener(() => {
  console.log('[SUID] Smart UI Decompiler installed.');
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

  // ── Toggle inspector: inject scripts & CSS into all frames, then activate ───
  if (request.action === 'injectAndToggle') {
    const tabId = request.tabId;

    chrome.scripting.insertCSS({
      target: { tabId, allFrames: true },
      files: ['content/inspector.css'],
    }).catch(err => console.log('[SUID] CSS inject (may already exist):', err));

    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      files: ['content/extractor.js', 'content/pointer-response.js', 'content/intelligence-core.js',
              'content/intelligence.js', 'content/inspector.js'],
    }).then(() => {
      // Send toggle only to the MAIN frame — iframes are passive (Mode A handled
      // by the main frame's srcdoc bypass, never need their own active inspector)
      chrome.tabs.sendMessage(tabId, {
        action: 'toggleInspector',
        isActive: request.isActive,
      });
    }).catch(err => console.error('[SUID] JS inject error:', err));

    sendResponse({ success: true });
    return true;
  }

  // ── Broadcast stop to ALL frames via a MAIN-world CustomEvent ───────────────
  // CustomEvents dispatched from MAIN world are visible to ISOLATED world
  // content scripts — this is the only reliable cross-frame stop mechanism in MV3
  if (request.action === 'stopAllInspectors') {
    const tabId = sender.tab && sender.tab.id;
    if (!tabId) { sendResponse({ success: false }); return true; }

    chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',                       // runs in page's JS world
      func: () => {
        // This CustomEvent crosses the MAIN↔ISOLATED boundary and triggers
        // the `document.addEventListener('__suid_deactivate__', ...)` in inspector.js
        document.dispatchEvent(new CustomEvent('__suid_deactivate__'));
      },
    }).catch(err => console.warn('[SUID] Stop broadcast error:', err));

    sendResponse({ success: true });
    return true;
  }

  // ── Optional CDP evidence adapter (never affects extraction) ────────────────
  if (request.action === 'suidObsActivate') {
    const targetTab = request.tabId || (sender.tab && sender.tab.id);
    Promise.resolve(SuidObs.activate(targetTab, request.tabUrl)).then(r => sendResponse(r))
      .catch(err => sendResponse({ status: 'Failed', error: String(err && err.message || err) }));
    return true;
  }
  if (request.action === 'suidObsStatus') {
    sendResponse(SuidObs.status());
    return true;
  }
  if (request.action === 'suidObsTake') {
    Promise.resolve(SuidObs.take()).then(r => sendResponse(r))
      .catch(err => sendResponse({ status: 'Failed', error: String(err && err.message || err) }));
    return true;
  }
  if (request.action === 'suidObsCancel') {
    Promise.resolve(SuidObs.detach('cancelled')).then(r => sendResponse(r))
      .catch(err => sendResponse({ status: 'Failed', error: String(err && err.message || err) }));
    return true;
  }

  // ── Capture a live canvas frame (WebGL / 2D) from the visible compositor ────
  // Cloned <canvas> nodes are blank, and toDataURL() is blank when
  // preserveDrawingBuffer is false. captureVisibleTab grabs what is really on
  // screen, which is the only faithful static fallback for shader effects.
  if (request.action === 'captureCanvas') {
    const tab = sender.tab;
    if (!tab || !tab.windowId) {
      sendResponse({ success: false, error: 'No sender tab/window' });
      return true;
    }
    const r = request.rect || {};
    const clip = {
      x: Math.max(0, Math.floor(r.x || 0)),
      y: Math.max(0, Math.floor(r.y || 0)),
      width: Math.max(1, Math.floor(r.width || 1)),
      height: Math.max(1, Math.floor(r.height || 1))
    };

    // captureVisibleTab has no `clip` option in MV3: capture the full visible tab,
    // then crop with OffscreenCanvas (service workers have no DOM <canvas>).
    chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }, async (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ success: false, error: chrome.runtime.lastError.message });
        return;
      }
      try {
        const scale = Math.max(1, Number(request.scale) || 1);
        const src = await createImageBitmap(await (await fetch(dataUrl)).blob());
        const w = Math.max(1, Math.round(clip.width * scale));
        const h = Math.max(1, Math.round(clip.height * scale));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(src, clip.x * scale, clip.y * scale, w, h, 0, 0, w, h);
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        sendResponse({ success: true, dataUrl: 'data:image/png;base64,' + btoa(binary) });
      } catch (err) {
        sendResponse({ success: false, error: 'clip failed: ' + err.message });
      }
    });
    return true;
  }

  // ── Arm the generic WebGL recorder for the next page load ───────────────────
  // document_start in MAIN world is required to see shader/program creation.
  if (request.action === 'armWebGLRecorder') {
    const SCRIPT_ID = 'suid-webgl-recorder';
    const registration = {
      id: SCRIPT_ID,
      matches: ['<all_urls>'],
      js: ['content/webgl-recorder.js'],
      runAt: 'document_start',
      world: 'MAIN',
      persistAcrossSessions: false,
    };
    chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
      .catch(() => {})
      .then(() => chrome.scripting.registerContentScripts([registration]))
      .then(() => new Promise(resolve => {
        chrome.storage.local.set({ pointerCalibrationPending: !!request.calibratePointer }, resolve);
      }))
      .then(() => {
        if (request.tabId) chrome.tabs.reload(request.tabId);
        sendResponse({ success: true });
      })
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // ── Fetch an image asset as an inline data URL (for live WebGL recipes) ────
  if (request.action === 'fetchImageAsDataUrl') {
    fetch(request.url)
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(blob => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      }))
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  // ── Fetch Unicorn Studio Scene JSON ─────────────────────────────────────────
  if (request.action === 'fetchUnicornScene') {
    const projectId = request.projectId;
    fetchUnicornSceneData(projectId)
      .then(data => sendResponse({ success: true, data }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // asynchronous response
  }
});

// Helper to fetch project data from official Unicorn Studio hosts
async function fetchUnicornSceneData(projectId) {
  try {
    const response = await fetch(`https://assets.unicorn.studio/embeds/${projectId}`);
    if (response.ok) {
      return await response.json();
    }
  } catch (err) {
    console.warn(`[SUID] assets.unicorn.studio fetch failed:`, err);
  }

  // Fallback to storage.googleapis.com
  const response = await fetch(`https://storage.googleapis.com/unicornstudio-production/embeds/${projectId}`);
  if (response.ok) {
    return await response.json();
  }
  throw new Error(`Failed to fetch scene data for project: ${projectId}`);
}

