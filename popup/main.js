document.addEventListener('DOMContentLoaded', () => {
  const inspectBtn  = document.getElementById('inspectBtn');
  const resultContainer = document.getElementById('resultContainer');
  const htmlCode    = document.getElementById('htmlCode');
  const copyBtn     = document.getElementById('copyBtn');
  const downloadBtn = document.getElementById('downloadBtn');

  let isInspecting = false;
  let currentHtml  = '';

  // ── Extraction Intelligence summary (capability statuses, not one boolean) ─
  function renderIntelligence(data) {
    const card = document.getElementById('intelSummary');
    if (!card) return;
    if (!data || !data.status || !data.schemaVersion) { card.style.display = 'none'; return; }
    card.style.display = 'block';

    document.getElementById('intelStrategy').textContent =
      (data.strategy && data.strategy.selected && (data.strategy.selected.strategy || data.strategy.selected)) || 'Extraction';
    document.getElementById('intelTech').textContent =
      (data.detection && data.detection.technologies || [])
        .map(t => `${t.name}: ${t.state}`).join(' · ') || 'Unknown';

    const badge = document.getElementById('intelBadge');
    const component = data.status.component || 'Unknown';
    badge.textContent = component;
    badge.className = 'intel-badge ' + String(component).toLowerCase().replace(/\s+/g, '-');

    const caps = document.getElementById('intelCaps');
    caps.textContent = '';
    ['visual', 'motion', 'interaction', 'offline', 'runtime'].forEach(k => {
      const span = document.createElement('span');
      const st = data.status[k] || 'Not Tested';
      span.textContent = `${k}: ${st}`;
      if (/Verified/.test(st)) span.className = 'good';
      else if (/Static|Not Recovered|Not Tested/.test(st)) span.className = 'neutral';
      else span.className = 'warn';
      caps.appendChild(span);
    });

    const warning = document.getElementById('intelWarning');
    const limits = Array.isArray(data.knownLimitations) ? data.knownLimitations : [];
    warning.textContent = data.strategy && data.strategy.requiresReload
      ? 'Live WebGL capture requires Arm WebGL Capture, then reload the page.'
      : (limits.length ? 'Limits: ' + limits.slice(0, 2).join(' · ') : '');

    const diag = document.getElementById('intelDiagnostics');
    diag.textContent = JSON.stringify({
      detection: data.detection,
      strategy: data.strategy,
      fallbacks: data.fallbacksAttempted,
      capabilities: data.capabilities,
      failureReasons: data.failureReasons,
      evidence: data.evidence
    }, null, 2);

    const obsOut = document.getElementById('obsDiagnostics');
    if (obsOut) {
      const obs = data.browserObservability || { status: 'Disabled' };
      obsOut.textContent = JSON.stringify({
        status: obs.status,
        componentId: obs.componentId, operationId: obs.operationId,
        categories: obs.categories,
        eventCounts: obs.counts,
        capturedEvents: obs.capturedEventCount,
        serviceWorkers: (obs.serviceWorkers || []).length,
        consoleErrors: (obs.counts && (obs.counts.Console || obs.counts.console)) || 0,
        enabledDomains: obs.enabledDomains || [], errors: obs.errors || [],
        limitations: obs.limitations,
        note: 'Evidence only — does not affect extraction, strategy or recovery status.'
      }, null, 2);
    }
  }

  // ── Helper: display raw HTML text in the code panel ──────────────────────
  function displayResult(data) {
    currentHtml = data.html || '';
    htmlCode.textContent = currentHtml;
    resultContainer.style.display = 'block';
    renderIntelligence(data);
  }

  // ── Load previously extracted data on popup open ──────────────────────────
  chrome.storage.local.get('extractedData', (result) => {
    if (result.extractedData) {
      displayResult(result.extractedData);
    }
  });

  // ── Copy Full HTML ────────────────────────────────────────────────────────
  copyBtn.addEventListener('click', () => {
    if (!currentHtml) return;
    navigator.clipboard.writeText(currentHtml).then(() => {
      copyBtn.textContent = 'Copied!';
      setTimeout(() => copyBtn.textContent = 'Copy HTML', 2000);
    });
  });

  // ── Download as .html file ────────────────────────────────────────────────
  downloadBtn.addEventListener('click', () => {
    if (!currentHtml) return;
    const blob = new Blob([currentHtml], { type: 'text/html' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = 'component.html';
    a.click();
    URL.revokeObjectURL(url);
  });

  // ── Download Full Page HTML ───────────────────────────────────────────────
  const downloadPageBtn = document.getElementById('downloadPageBtn');
  downloadPageBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return;

      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
        }
      }, (results) => {
        if (chrome.runtime.lastError || !results || !results[0]) {
          alert('Cannot download this page. Try refreshing the tab.');
          return;
        }

        const pageHtml = results[0].result;
        const blob = new Blob([pageHtml], { type: 'text/html' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        
        // Clean up file name from special characters
        const safeName = (tab.title || 'page').replace(/[^a-z0-9]/gi, '_').toLowerCase();
        a.download = `${safeName}.html`;
        a.click();
        URL.revokeObjectURL(url);
      });
    } catch (err) {
      console.error('Failed to download full page:', err);
      alert('Failed to download page HTML.');
    }
  });

  // ── Inspect Button toggle ─────────────────────────────────────────────────
  inspectBtn.addEventListener('click', async () => {
    isInspecting = !isInspecting;

    if (isInspecting) {
      inspectBtn.textContent = 'Stop Inspecting';
      inspectBtn.classList.replace('primary', 'danger');
    } else {
      inspectBtn.textContent = 'Inspect Element';
      inspectBtn.classList.replace('danger', 'primary');
    }

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    chrome.runtime.sendMessage(
      { action: 'injectAndToggle', tabId: tab.id, isActive: isInspecting },
      (response) => {
        if (chrome.runtime.lastError) {
          alert('Cannot inspect this page. Try refreshing the tab.');
          isInspecting = false;
          inspectBtn.textContent = 'Inspect Element';
          inspectBtn.classList.replace('danger', 'primary');
        }
      }
    );
  });

  // ── Arm generic WebGL recorder (reloads the tab with a document_start hook) ─
  const armWebGLBtn = document.getElementById('armWebGLBtn');
  if (armWebGLBtn) {
    armWebGLBtn.addEventListener('click', async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return;
        armWebGLBtn.textContent = 'Arming…';
        chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: tab.id }, (res) => {
          if (chrome.runtime.lastError || !res || !res.success) {
            armWebGLBtn.textContent = 'Arm failed';
          } else {
            armWebGLBtn.textContent = 'Armed ✓';
          }
          setTimeout(() => { armWebGLBtn.textContent = 'Arm WebGL Capture'; }, 2500);
        });
      } catch (err) {
        armWebGLBtn.textContent = 'Arm failed';
        setTimeout(() => { armWebGLBtn.textContent = 'Arm WebGL Capture'; }, 2500);
      }
    });
  }

  const obsBtn = document.getElementById('obsBtn');
  if (obsBtn) {
    obsBtn.addEventListener('click', () => {
      const ok = confirm('Browser Observability is optional and evidence-only.\n\n' +
        'It requests the debugger permission to read network, WebSocket, frame, console and script metadata for this tab during one extraction. ' +
        'It never changes extraction decisions, never sends data anywhere, and never stores message bodies, cookies or tokens.\n\n' +
        'Continue?');
      if (!ok) { obsBtn.textContent = 'Permission Denied'; setTimeout(() => { obsBtn.textContent = 'Enable Observability'; }, 2200); return; }
      obsBtn.textContent = 'Requesting…';
      chrome.permissions.request({ permissions: ['debugger'] }, (granted) => {
        if (!granted) { obsBtn.textContent = 'Permission Denied'; setTimeout(() => { obsBtn.textContent = 'Enable Observability'; }, 2200); return; }
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          chrome.runtime.sendMessage({ action: 'suidObsActivate', tabId: tabs[0] && tabs[0].id,
            tabUrl: tabs[0] && tabs[0].url }, (res) => {
            obsBtn.textContent = (chrome.runtime.lastError || !res || /Failed|Denied|Required/.test(res.status || ''))
              ? 'Attach failed' : 'Observing: ' + (res.status || 'unknown');
            setTimeout(() => { obsBtn.textContent = 'Enable Observability'; }, 2600);
          });
        });
      });
    });
  }

  const calibrateBtn = document.getElementById('calibrateBtn');
  if (calibrateBtn) {
    calibrateBtn.addEventListener('click', async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) return;
        calibrateBtn.textContent = 'Arming…';
        chrome.runtime.sendMessage({ action: 'armWebGLRecorder', tabId: tab.id, calibratePointer: true }, (res) => {
          calibrateBtn.textContent = (chrome.runtime.lastError || !res || !res.success) ? 'Arm failed' : 'Armed ✓';
          setTimeout(() => { calibrateBtn.textContent = 'Arm + Calibrate Pointer'; }, 2500);
        });
      } catch (err) {
        calibrateBtn.textContent = 'Arm failed';
        setTimeout(() => { calibrateBtn.textContent = 'Arm + Calibrate Pointer'; }, 2500);
      }
    });
  }

  // ── Listen for live extraction from content script ────────────────────────
  chrome.runtime.onMessage.addListener((request) => {
    if (request.action === 'elementExtracted') {
      // Reset button state (popup stays open for srcdoc/async cases)
      isInspecting = false;
      inspectBtn.textContent = 'Inspect Element';
      inspectBtn.classList.replace('danger', 'primary');

      displayResult(request.data);
    }
  });
});
