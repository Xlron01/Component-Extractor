// Cross-target module loading: Chrome's MV3 service worker uses importScripts;
// Firefox MV3 background scripts load each manifest-listed file directly and
// do not expose importScripts at all (a bare importScripts() call there would
// kill the background at load time, before any listener registers).
function suidImportScripts(path) {
  try {
    if (typeof importScripts === 'function') importScripts(path);
  } catch (err) { /* firefox target: absent by design / already loaded */ }
}
suidImportScripts('platform/adapter.js');
suidImportScripts('background/security.js');
suidImportScripts('background/storage.js');
suidImportScripts('background/job-manager.js');
// CDP observability is a Chrome-only module and is not shipped in the Firefox
// package; guarded on both counts (missing function AND missing file).
suidImportScripts('background/observability.js');

// One Job Manager for the whole background context: extraction is serialized,
// survives popup closure, and owns all job/library data commands.
const SuidJobStore = SuidStorage.createStore({});
// Storage initialization must never take down the background context.
SuidJobStore.ready.catch(err => console.warn('[SUID] storage init failed:', err));
const SuidJobManager = SuidJobs.create({
  storage: SuidJobStore,
  chrome,
  hooks: {
    detach: () => (typeof SuidObs !== 'undefined' && SuidObs.status().attached
      ? SuidObs.detach('cancelled') : Promise.resolve({ detached: false }))
  }
});

// Cross-browser platform adapter (FIREFOX-PORT-01). Chrome branch forwards to
// the same chrome object the product always used; Firefox branch supplies the
// supported subset and capability flags. All browser differences live here.
const SuidPlatform = SUIDPlatform.createApi(chrome);

chrome.runtime.onInstalled.addListener(() => {
  console.log('[SUID] Component Extractor installed.');
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

  // ── Reusable job manager contract (jobs, library, workspace, selection) ────
  if (SuidJobManager.handleMessage(request, sender, sendResponse)) return true;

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
        tabId,
        // Legacy popup toggle keeps the direct window.suidExtract path.
        queueMode: false,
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
  // Firefox has no debugger API: report Unsupported honestly, never fail the
  // extraction and never imply CDP evidence.
  if (request.action === 'suidObsActivate') {
    if (!SuidPlatform.capabilities.debugger) {
      sendResponse({
        status: 'Unsupported', tabId: request.tabId || (sender.tab && sender.tab.id),
        note: 'Unsupported on this browser', browser: SuidPlatform.browserName
      });
      return true;
    }
    const targetTab = request.tabId || (sender.tab && sender.tab.id);
    Promise.resolve(SuidObs.activate(targetTab, request.tabUrl)).then(r => sendResponse(r))
      .catch(err => sendResponse({ status: 'Failed', error: String(err && err.message || err) }));
    return true;
  }
  if (request.action === 'suidObsStatus') {
    if (!SuidPlatform.capabilities.debugger) {
      sendResponse({ status: 'Unsupported', note: 'Unsupported on this browser',
        browser: SuidPlatform.browserName });
      return true;
    }
    sendResponse(SuidObs.status());
    return true;
  }
  if (request.action === 'suidObsTake') {
    if (!SuidPlatform.capabilities.debugger) {
      sendResponse({ status: 'Unsupported', note: 'Unsupported on this browser',
        browser: SuidPlatform.browserName });
      return true;
    }
    Promise.resolve(SuidObs.take()).then(r => sendResponse(r))
      .catch(err => sendResponse({ status: 'Failed', error: String(err && err.message || err) }));
    return true;
  }
  if (request.action === 'suidObsCancel') {
    if (!SuidPlatform.capabilities.debugger) {
      sendResponse({ status: 'Unsupported', note: 'Unsupported on this browser',
        browser: SuidPlatform.browserName, detached: true });
      return true;
    }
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

    // captureVisibleTab captures the ACTIVE tab of the window — not the source
    // tab. The Workspace tab auto-opens right after the enqueue and becomes the
    // active tab, so without this the "captured frame" would be a screenshot of
    // the extension's own Workspace UI instead of the page component (the exact
    // user-reported bug). Activate the source tab for the duration of the
    // capture, then restore the previously active tab.
    const captureSourceTab = (done) => {
      if (tab.id == null) { captureNow(() => done()); return; }
      let restoreTabId = null;
      const finish = () => {
        if (restoreTabId != null && restoreTabId !== tab.id) {
          try {
            chrome.tabs.update(restoreTabId, { active: true }, () => void chrome.runtime.lastError);
          } catch (_) { /* best effort restore */ }
        }
        done();
      };
      chrome.tabs.query({ windowId: tab.windowId, active: true }, (activeTabs) => {
        const active = activeTabs && activeTabs[0];
        if (!active || active.id === tab.id) { captureNow(() => done()); return; }
        restoreTabId = active.id;
        try {
          chrome.tabs.update(tab.id, { active: true }, () => {
            if (chrome.runtime.lastError) { captureNow(() => done()); return; }
            captureNow(finish);
          });
        } catch (_) { captureNow(finish); }
      });
    };

    function captureNow(done) {
      // captureVisibleTab has no `clip` option in MV3: capture the full visible
      // tab, then crop with OffscreenCanvas (service workers have no DOM canvas).
      chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }, async (dataUrl) => {
        try {
          if (chrome.runtime.lastError) {
            sendResponse({ success: false, error: chrome.runtime.lastError.message });
            return;
          }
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
        } finally {
          done();
        }
      });
    }

    captureSourceTab(() => {});
    return true;
  }

  // ── Arm the generic WebGL recorder for the next page load ───────────────────
  // document_start in MAIN world is required to see shader/program creation.
  // Chrome uses dynamic registration; Firefox uses the static manifest script
  // plus the persisted flag — the adapter owns that difference.
  if (request.action === 'armWebGLRecorder') {
    SuidPlatform.armWebGLRecorder({
      tabId: request.tabId,
      calibratePointer: !!request.calibratePointer
    })
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err && err.message }));
    return true;
  }

  // ── Fetch an image asset as an inline data URL (for live WebGL recipes) ────
  if (request.action === 'fetchImageAsDataUrl') {
    SuidSecurity.safeFetch(request.url)
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then(async blob => {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        }
        return 'data:' + (blob.type || 'application/octet-stream') + ';base64,' + btoa(binary);
      })
      .then(dataUrl => sendResponse({ success: true, dataUrl }))
      .catch(err => sendResponse({ success: false, error: SuidSecurity.redactText(err.message) }));
    return true;
  }

  // ── Fetch Unicorn Studio Scene JSON ─────────────────────────────────────────
  if (request.action === 'fetchUnicornScene') {
    const projectId = request.projectId;
    fetchUnicornSceneData(projectId)
      .then(data => sendResponse({ success: true, data }))
      .catch(err => sendResponse({ success: false, error: SuidSecurity.redactText(err.message) }));
    return true; // asynchronous response
  }
});

// Helper to fetch project data from fixed, validated Unicorn Studio hosts.
// Project ids are allowlisted and every redirect is checked for http(s) only.
async function fetchUnicornSceneData(projectId) {
  return SuidSecurity.fetchUnicornScene(projectId);
}

