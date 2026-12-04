/* Component Extractor — Workspace controller.
 * Dependency-free. All backend calls use the fixed suid* message contract.
 * The preview is an isolated iframe (allow-scripts, no allow-same-origin) fed by srcdoc. */
(function () {
  'use strict';

  var ACTIVE_STATUSES = [
    'Queued', 'Processing', 'Awaiting Reload', 'Awaiting Calibration', 'Validating'
  ];
  var FINISHED_STATUSES = ['Completed', 'Partial', 'Failed', 'Cancelled'];
  var EXPORTABLE_STATUSES = ['Completed', 'Partial'];

  var CAPABILITIES = [
    { key: 'structure', label: 'Structure', phrase: 'page structure', aliases: [] },
    { key: 'appearance', label: 'Appearance', phrase: 'styling', aliases: ['visual'] },
    { key: 'motion', label: 'Motion', phrase: 'motion', aliases: [] },
    { key: 'interaction', label: 'Interaction', phrase: 'interaction', aliases: [] }
  ];

  var STATUS_LABELS = {
    'Queued': 'Queued',
    'Processing': 'Extracting',
    'Awaiting Reload': 'Waiting for a page reload',
    'Awaiting Calibration': 'Waiting for pointer calibration',
    'Validating': 'Checking the result',
    'Completed': 'Completed',
    'Partial': 'Partially recovered',
    'Failed': 'Failed',
    'Cancelled': 'Cancelled',
    'Unknown': 'Unknown'
  };

  var state = {
    jobs: [],
    currentId: null,
    currentJob: null,
    currentStatus: null,
    view: 'overview',
    query: '',
    filter: 'all',
    sort: 'newest',
    selectedIds: {},
    library: [],
    usedNames: {},
    confirmResolver: null,
    lastFocus: null,
    toastTimer: null,
    pollTimer: null,
    focusIndex: 0,
    previewUrl: null
  };

  /* ── Small utilities ─────────────────────────────────────── */

  function byId(id) { return document.getElementById(id); }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Firefox suspends the non-persistent background after a short idle window;
  // a message sent while it is down fails with "Receiving end does not exist"
  // and the page restart answers the retry. Chrome answers the first attempt,
  // so the retry is inert there.
  function sendOnce(message, resolve, attempt) {
    try {
      chrome.runtime.sendMessage(message, function (response) {
        if (chrome.runtime.lastError) {
          var msg = chrome.runtime.lastError.message || '';
          if (attempt < 2 && /receiving end does not exist/i.test(msg)) {
            setTimeout(function () { sendOnce(message, resolve, attempt + 1); }, 700);
            return;
          }
          resolve({ success: false, error: msg });
          return;
        }
        resolve(response || { success: false });
      });
    } catch (error) {
      resolve({ success: false, error: error && error.message });
    }
  }

  function send(action, payload) {
    return new Promise(function (resolve) {
      var message = { action: action };
      if (payload) {
        Object.keys(payload).forEach(function (key) { message[key] = payload[key]; });
      }
      sendOnce(message, resolve, 1);
    });
  }

  // Action messages may return only {success:true} or no body at all.
  function isOk(response) { return !response || response.success !== false; }

  function storageGet(key) {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get(key, function (result) { resolve(result && result[key]); });
      } catch (error) {
        resolve(null);
      }
    });
  }

  function storageRemove(key) {
    try { chrome.storage.local.remove(key); } catch (error) { /* ignore */ }
  }

  function normaliseStatus(value) {
    var raw = String(value || '').trim().toLowerCase().replace(/[\s_]+/g, ' ');
    var map = {
      'queued': 'Queued', 'processing': 'Processing', 'in progress': 'Processing',
      'awaiting reload': 'Awaiting Reload', 'awaiting calibration': 'Awaiting Calibration',
      'validating': 'Validating', 'completed': 'Completed', 'success': 'Completed',
      'partial': 'Partial', 'failed': 'Failed', 'error': 'Failed',
      'cancelled': 'Cancelled', 'canceled': 'Cancelled'
    };
    return map[raw] || (value ? String(value) : 'Unknown');
  }

  function statusLabel(status) { return STATUS_LABELS[status] || String(status || 'Unknown'); }

  function statusClass(status) {
    if (status === 'Queued') return 'st-queued';
    if (ACTIVE_STATUSES.indexOf(status) !== -1) return 'st-active';
    if (status === 'Completed') return 'st-completed';
    if (status === 'Partial') return 'st-partial';
    if (status === 'Failed') return 'st-failed';
    if (status === 'Cancelled') return 'st-cancelled';
    return '';
  }

  function getHost(url) {
    if (!url) return 'Unknown site';
    try { return new URL(String(url)).hostname || 'Unknown site'; }
    catch (error) { return 'Unknown site'; }
  }

  function formatTime(value) {
    if (!value) return '—';
    var date = new Date(value);
    if (isNaN(date.getTime())) return '—';
    var minutes = Math.round((Date.now() - date.getTime()) / 60000);
    if (minutes < 1) return 'just now';
    if (minutes < 60) return minutes + 'm ago';
    var hours = Math.round(minutes / 60);
    if (hours < 24) return hours + 'h ago';
    var days = Math.round(hours / 24);
    if (days < 7) return days + 'd ago';
    return date.toLocaleDateString();
  }

  function exactTime(value) {
    if (!value) return '';
    var date = new Date(value);
    return isNaN(date.getTime()) ? '' : date.toLocaleString();
  }

  function nameOf(job) { return (job && job.componentName) || 'Untitled extraction'; }

  function plainError(error) {
    if (!error) return '';
    if (typeof error === 'string') return error;
    if (typeof error === 'object') {
      if (error.message) return String(error.message);
      if (error.reason) return String(error.reason);
      if (error.code) return String(error.code);
      try { return JSON.stringify(error); } catch (e) { return 'Unknown problem'; }
    }
    return String(error);
  }

  function getResult(job) {
    if (job && job.result && typeof job.result === 'object') return job.result;
    return {};
  }

  function getHtml(job) {
    var result = job && job.result;
    if (typeof result === 'string') return result;
    if (result && typeof result === 'object' && typeof result.html === 'string') return result.html;
    return '';
  }


  // Captured frames produced by the extension's own capture path are marked in
  // the artifact (data-suid-canvas-freeze / data-suid-static-fallback). Firefox
  // cannot render data:/blob: images inside the opaque-origin preview sandbox,
  // so the workspace shows those frames itself as plain <img> elements — an
  // image cannot execute anything, and only known-raster MIME types within a
  // bounded size are accepted (never SVG, never the sandboxed HTML).
  var CAPTURED_FRAME_MIME = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i;
  var CAPTURED_FRAME_MAX = 6 * 1024 * 1024;
  function capturedFrames(html) {
    if (!html || typeof html !== 'string') return [];
    try {
      var doc = new DOMParser().parseFromString(html, 'text/html');
      var imgs = doc.querySelectorAll('img[data-suid-canvas-freeze], img[data-suid-static-fallback]');
      var out = [];
      for (var i = 0; i < imgs.length && out.length < 4; i++) {
        var src = imgs[i].getAttribute('src') || '';
        if (!CAPTURED_FRAME_MIME.test(src)) continue;
        if (src.length > CAPTURED_FRAME_MAX) continue;
        var alt = imgs[i].getAttribute('alt') || '';
        out.push({
          src: src,
          label: imgs[i].hasAttribute('data-suid-static-fallback')
            ? 'Captured frame (static)' : 'Canvas capture (static)',
          dimensions: alt || null
        });
      }
      return out;
    } catch (err) { return []; }
  }

  function renderCapturedFrames(html) {
    var box = byId('capturedFrames');
    if (!box) return;
    box.textContent = '';
    var frames = capturedFrames(html);
    if (!frames.length) { box.hidden = true; return; }
    frames.forEach(function (frame) {
      var fig = document.createElement('figure');
      fig.className = 'ce-captured-frame';
      var img = document.createElement('img');
      img.src = frame.src;
      img.alt = frame.label;
      var cap = document.createElement('figcaption');
      cap.textContent = frame.label +
        (frame.dimensions ? ' — ' + frame.dimensions : '');
      fig.appendChild(img);
      fig.appendChild(cap);
      box.appendChild(fig);
    });
    box.hidden = false;
  }

  function getThumbnail(job) {
    var result = getResult(job);
    var evidence = (job && job.evidence) || {};
    var candidates = [
      result.thumbnail, result.screenshot,
      evidence.thumbnail, evidence.screenshot
    ];
    for (var i = 0; i < candidates.length; i++) {
      var value = candidates[i];
      if (typeof value === 'string' && /^data:image\//i.test(value)) return value;
    }
    return '';
  }

  function findJob(id) {
    for (var i = 0; i < state.jobs.length; i++) {
      if (String(state.jobs[i].operationId) === String(id)) return state.jobs[i];
    }
    return null;
  }

  function isEligible(job) {
    return !!job &&
      EXPORTABLE_STATUSES.indexOf(normaliseStatus(job.status)) !== -1 &&
      !!getHtml(job);
  }

  /* ── Capability and recovery language ───────────────────── */

  function capitalise(value) { return value.charAt(0).toUpperCase() + value.slice(1); }

  function normaliseCapability(value) {
    var text = String(value == null ? '' : value).trim().toLowerCase().replace(/[\s_]+/g, ' ');
    if (/^verif/.test(text)) return 'Verified';
    if (/^part/.test(text)) return 'Partial';
    if (/^static/.test(text)) return 'Static';
    if (/not\s*recover/.test(text)) return 'Not Recovered';
    if (/not\s*test/.test(text)) return 'Not Tested';
    if (/^fail/.test(text)) return 'Not Recovered';
    if (/^unknown/.test(text)) return 'Unknown';
    return 'Unknown';
  }

  function capabilityStatus(job, capability) {
    var result = getResult(job);
    var statuses = result.status || {};
    var capabilities = result.capabilities || {};
    var keys = [capability.key].concat(capability.aliases || []);
    var candidates = [];

    keys.forEach(function (key) {
      var upper = capitalise(key);
      candidates.push(statuses[key], statuses[upper]);
      var entry = capabilities[key] || capabilities[upper];
      if (entry && typeof entry === 'object') {
        candidates.push(entry.status, entry.state, entry.result);
      } else {
        candidates.push(entry);
      }
    });

    for (var i = 0; i < candidates.length; i++) {
      var value = candidates[i];
      if (value != null && String(value).trim() !== '') return normaliseCapability(value);
    }
    return 'Unknown';
  }

  function tagClass(status) {
    if (status === 'Verified') return 'ce-tag-verified';
    if (status === 'Partial' || status === 'Static') return 'ce-tag-partial';
    if (status === 'Not Recovered') return 'ce-tag-missing';
    return 'ce-tag-unknown';
  }

  function joinPhrases(items) {
    if (!items.length) return '';
    if (items.length === 1) return items[0];
    if (items.length === 2) return items[0] + ' and ' + items[1];
    return items.slice(0, -1).join(', ') + ', and ' + items[items.length - 1];
  }

  function limitationList(job) {
    var result = getResult(job);
    var values = result.knownLimitations || result.limitations || [];
    if (!Array.isArray(values)) return [];
    return values.filter(function (item) { return item != null && String(item).trim() !== ''; })
      .map(function (item) { return String(item); });
  }

  function nextStep(job) {
    var status = normaliseStatus(job && job.status);
    if (status === 'Awaiting Reload') {
      return 'Reload the page you selected from, then choose the component again.';
    }
    if (status === 'Awaiting Calibration') {
      return 'Finish the pointer calibration on the page, then choose the component again.';
    }
    if (status === 'Failed') {
      var reason = plainError(job && job.error);
      return reason
        ? 'The extractor could not finish this component: ' + reason + ' Try again, or see Advanced Diagnostics for details.'
        : 'The extractor could not finish this component. Try again, or see Advanced Diagnostics for details.';
    }
    if (status === 'Partial') {
      return 'Some parts are missing. Review the list above before reusing this component.';
    }
    if (job && job.retryInfo) {
      return 'A retry is available for this extraction.';
    }
    return '';
  }

  function externalUrls(html) {
    var found = [];
    var seen = {};
    var patterns = [
      /\b(?:src|href|data-src|data-href)\s*=\s*["']\s*(https?:\/\/[^"'\s>]+)/gi,
      /url\(\s*["']?\s*(https?:\/\/[^)'"\s]+)/gi
    ];
    patterns.forEach(function (pattern) {
      var match;
      while ((match = pattern.exec(html)) !== null) {
        var url = match[1];
        if (!seen[url]) { seen[url] = true; found.push(url); }
      }
    });
    return found;
  }

  /* ── Toast and confirmation ─────────────────────────────── */

  function toast(message, isError) {
    var node = byId('toast');
    if (!node) return;
    node.textContent = message;
    node.className = 'ce-toast' + (isError ? ' is-error' : '');
    node.hidden = false;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { node.hidden = true; }, isError ? 6500 : 4200);
  }

  function closeConfirm(result) {
    var overlay = byId('confirmOverlay');
    if (overlay) overlay.hidden = true;
    if (state.lastFocus && state.lastFocus.isConnected) {
      try { state.lastFocus.focus(); } catch (error) { /* ignore */ }
    }
    state.lastFocus = null;
    if (state.confirmResolver) {
      var resolve = state.confirmResolver;
      state.confirmResolver = null;
      resolve(result);
    }
  }

  function confirmAction(title, message, okLabel, isDanger) {
    return new Promise(function (resolve) {
      state.lastFocus = document.activeElement;
      byId('confirmTitle').textContent = title;
      byId('confirmMessage').textContent = message;
      var ok = byId('confirmOk');
      ok.textContent = okLabel || 'Confirm';
      ok.className = 'ce-btn ' + (isDanger === false ? 'ce-btn-primary' : 'ce-btn-danger');
      state.confirmResolver = resolve;
      byId('confirmOverlay').hidden = false;
      ok.focus();
    });
  }

  /* ── Views and navigation ───────────────────────────────── */

  function decodeSafe(value) {
    try { return decodeURIComponent(value); }
    catch (error) { return value; }
  }

  function parseHash() {
    var raw = String(location.hash || '').replace(/^#\/?/, '');
    if (raw.indexOf('job/') === 0) {
      return { view: 'detail', id: decodeSafe(raw.slice(4)) };
    }
    if (raw === 'library' || raw === 'settings' || raw === 'overview') {
      return { view: raw, id: null };
    }
    return { view: 'overview', id: null };
  }

  function updateTabs() {
    var active = state.view === 'detail' ? 'overview' : state.view;
    var tabs = document.querySelectorAll('.ce-tab');
    for (var i = 0; i < tabs.length; i++) {
      var tab = tabs[i];
      var selected = tab.getAttribute('data-view') === active;
      tab.classList.toggle('is-active', selected);
      tab.setAttribute('aria-selected', String(selected));
    }
  }

  function showPanel(view) {
    var panels = document.querySelectorAll('[data-view-panel]');
    for (var i = 0; i < panels.length; i++) {
      var panel = panels[i];
      var active = panel.getAttribute('data-view-panel') === view;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    }
    var sidebar = byId('sidebar');
    if (sidebar) sidebar.classList.remove('is-open');
  }

  function renderFromHash() {
    var parsed = parseHash();
    state.view = parsed.view;
    updateTabs();
    showPanel(parsed.view);

    if (parsed.view === 'detail' && parsed.id) {
      loadJob(parsed.id);
    } else if (parsed.view === 'library') {
      loadLibrary();
    } else {
      renderOverview();
    }
  }

  function navigate(view, id) {
    var hash = (view === 'detail' && id)
      ? 'job/' + encodeURIComponent(id)
      : (view === 'detail' ? 'overview' : view);
    var target = '#' + hash;
    if (location.hash !== target) location.hash = target;
    else renderFromHash();
  }

  /* ── Job list ───────────────────────────────────────────── */

  function filteredJobs() {
    var query = state.query.trim().toLowerCase();
    var list = state.jobs.filter(function (job) {
      var status = normaliseStatus(job && job.status);
      if (state.filter === 'active' && ACTIVE_STATUSES.indexOf(status) === -1) return false;
      if (FINISHED_STATUSES.indexOf(state.filter) !== -1 && status !== state.filter) return false;
      if (query) {
        var haystack = [
          nameOf(job), getHost(job && job.sourceUrl), job && job.sourceUrl,
          statusLabel(status), job && job.componentIdentity
        ].join(' ').toLowerCase();
        if (haystack.indexOf(query) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      var timeA = new Date(a.updatedAt || a.createdAt || 0).getTime() || 0;
      var timeB = new Date(b.updatedAt || b.createdAt || 0).getTime() || 0;
      if (state.sort === 'oldest') return timeA - timeB;
      if (state.sort === 'name') return nameOf(a).localeCompare(nameOf(b));
      return timeB - timeA;
    });
    return list;
  }

  function rowMarkup(job, index) {
    var id = esc(job.operationId);
    var status = normaliseStatus(job.status);
    var thumb = getThumbnail(job);
    var selected = !!state.selectedIds[job.operationId];
    var current = String(job.operationId) === String(state.currentId);
    var actions = [];

    if (ACTIVE_STATUSES.indexOf(status) !== -1) {
      actions.push('<button class="ce-row-btn" type="button" data-act="cancel" data-id="' + id + '">Cancel</button>');
    } else {
      actions.push('<button class="ce-row-btn" type="button" data-act="retry" data-id="' + id + '">Retry</button>');
    }
    actions.push('<button class="ce-row-btn is-danger" type="button" data-act="delete" data-id="' + id + '">Delete</button>');

    return '' +
      '<div class="ce-job-row' + (current ? ' is-current' : '') + (selected ? ' is-selected' : '') + '"' +
      ' role="option" aria-selected="' + (current || selected ? 'true' : 'false') + '"' +
      ' data-id="' + id + '" tabindex="' + (index === state.focusIndex ? '0' : '-1') + '">' +
        '<input class="ce-check" type="checkbox" data-check="' + id + '"' + (selected ? ' checked' : '') +
          ' aria-label="Select ' + esc(nameOf(job)) + '">' +
        '<div class="ce-job-main">' +
          '<div class="ce-job-top">' +
            '<span class="ce-job-name" title="' + esc(nameOf(job)) + '">' + esc(nameOf(job)) + '</span>' +
            '<span class="ce-status ' + statusClass(status) + '">' + esc(statusLabel(status)) + '</span>' +
          '</div>' +
          '<div class="ce-job-sub">' +
            '<span class="ce-job-host" title="' + esc(job.sourceUrl || '') + '">' + esc(getHost(job.sourceUrl)) + '</span>' +
            '<span class="ce-dot" aria-hidden="true"></span>' +
            '<span class="ce-job-time" title="' + esc(exactTime(job.updatedAt || job.createdAt)) + '">' + esc(formatTime(job.updatedAt || job.createdAt)) + '</span>' +
          '</div>' +
          (thumb ? '<img class="ce-thumb" src="' + esc(thumb) + '" alt="Preview of ' + esc(nameOf(job)) + '">' : '') +
          '<div class="ce-row-actions">' + actions.join('') + '</div>' +
        '</div>' +
      '</div>';
  }

  function renderJobList() {
    var list = byId('jobList');
    var jobs = filteredJobs();
    if (state.focusIndex >= jobs.length) state.focusIndex = Math.max(0, jobs.length - 1);
    if (!jobs.length) {
      list.innerHTML = '<div class="ce-empty">No extractions match this view.</div>';
      return;
    }
    list.innerHTML = jobs.map(rowMarkup).join('');
  }

  function updateSelectionUI() {
    var ids = Object.keys(state.selectedIds).filter(function (id) { return state.selectedIds[id]; });
    var eligible = ids.filter(function (id) { return isEligible(findJob(id)); });
    byId('selectionCount').textContent = ids.length + ' selected';
    byId('exportSelectedBtn').disabled = eligible.length === 0;
    byId('sidebarCount').textContent = String(state.jobs.length);
  }

  function toggleSelect(id) {
    if (state.selectedIds[id]) delete state.selectedIds[id];
    else state.selectedIds[id] = true;
    renderJobList();
    updateSelectionUI();
  }

  function moveFocus(delta) {
    var jobs = filteredJobs();
    if (!jobs.length) return;
    state.focusIndex = (state.focusIndex + delta + jobs.length) % jobs.length;
    renderJobList();
    var rows = byId('jobList').querySelectorAll('.ce-job-row');
    var row = rows[state.focusIndex];
    if (row) {
      row.scrollIntoView({ block: 'nearest' });
      row.focus();
    }
  }

  /* ── Overview ───────────────────────────────────────────── */

  function renderOverview() {
    var counts = {
      Total: state.jobs.length,
      Processing: state.jobs.filter(function (j) {
        var s = normaliseStatus(j.status);
        return s !== 'Queued' && ACTIVE_STATUSES.indexOf(s) !== -1;
      }).length,
      Queued: state.jobs.filter(function (j) { return normaliseStatus(j.status) === 'Queued'; }).length,
      Completed: state.jobs.filter(function (j) { return normaliseStatus(j.status) === 'Completed'; }).length,
      Partial: state.jobs.filter(function (j) { return normaliseStatus(j.status) === 'Partial'; }).length,
      Failed: state.jobs.filter(function (j) { return normaliseStatus(j.status) === 'Failed'; }).length
    };

    var labels = ['Total', 'Processing', 'Queued', 'Completed', 'Partial', 'Failed'];
    byId('overviewCounts').innerHTML = labels.map(function (label) {
      return '<div class="ce-count"><span class="ce-count-value">' + counts[label] + '</span>' +
        '<span class="ce-count-label">' + label + '</span></div>';
    }).join('');

    var active = ACTIVE_STATUSES.reduce(function (sum, status) {
      return sum + state.jobs.filter(function (j) { return normaliseStatus(j.status) === status; }).length;
    }, 0);

    if (!state.jobs.length) {
      byId('overviewSummary').textContent = 'No extractions yet. Start one from here or from the popup.';
    } else if (active > 0) {
      byId('overviewSummary').textContent = active + (active === 1 ? ' extraction is' : ' extractions are') + ' still running.';
    } else {
      byId('overviewSummary').textContent = 'All extractions have finished. Open one to review or export it.';
    }

    var recent = state.jobs.slice().sort(function (a, b) {
      return new Date(b.updatedAt || b.createdAt || 0).getTime() - new Date(a.updatedAt || a.createdAt || 0).getTime();
    }).slice(0, 6);

    byId('recentList').innerHTML = recent.length
      ? recent.map(function (job) {
          var status = normaliseStatus(job.status);
          return '<div class="ce-recent-row" role="button" tabindex="0" data-id="' + esc(job.operationId) + '">' +
            '<span class="ce-recent-name">' + esc(nameOf(job)) + '</span>' +
            '<span class="ce-recent-host">' + esc(getHost(job.sourceUrl)) + '</span>' +
            '<span class="ce-status ' + statusClass(status) + '">' + esc(statusLabel(status)) + '</span>' +
          '</div>';
        }).join('')
      : '<div class="ce-empty">Nothing recent yet.</div>';
  }

  /* ── Detail ─────────────────────────────────────────────── */

  function renderDetailsCard(job) {
    var rows = [
      ['Component', nameOf(job)],
      ['Source', getHost(job.sourceUrl)],
      ['Status', statusLabel(normaliseStatus(job.status))],
      ['Created', exactTime(job.createdAt)],
      ['Updated', exactTime(job.updatedAt)],
      ['Source tab', job.sourceTabId != null ? String(job.sourceTabId) : ''],
      ['Frame', job.sourceFrameId != null ? String(job.sourceFrameId) : ''],
      ['Selection', job.componentIdentity ? plainError(job.componentIdentity) : '']
    ];
    byId('detailsGrid').innerHTML = rows.filter(function (row) { return row[1] && String(row[1]).trim() !== ''; })
      .map(function (row) {
        return '<div class="ce-kv-row"><span class="ce-kv-key">' + esc(row[0]) + '</span>' +
          '<span class="ce-kv-val" title="' + esc(row[1]) + '">' + esc(row[1]) + '</span></div>';
      }).join('') || '<p class="ce-subtle">No details recorded.</p>';
  }

  function renderRecoveryReport(job) {
    var recovered = [];
    var missing = [];
    var unchecked = [];

    CAPABILITIES.forEach(function (capability) {
      var status = capabilityStatus(job, capability);
      var item = { label: capability.label, phrase: capability.phrase, status: status };
      if (status === 'Verified' || status === 'Partial' || status === 'Static') recovered.push(item);
      else if (status === 'Not Recovered') missing.push(item);
      else unchecked.push(item);
    });

    var lead = [];
    if (recovered.length) {
      lead.push(joinPhrases(recovered.map(function (item) { return item.phrase; })) +
        ' ' + (recovered.length === 1 ? 'was' : 'were') + ' recovered');
    }
    if (missing.length) {
      lead.push(joinPhrases(missing.map(function (item) { return item.phrase; })) +
        ' ' + (missing.length === 1 ? 'was' : 'were') + ' not recovered');
    }
    if (unchecked.length) {
      lead.push(joinPhrases(unchecked.map(function (item) { return item.phrase; })) +
        ' ' + (unchecked.length === 1 ? 'was' : 'were') + ' not checked');
    }

    var html = '<p class="ce-report-lead">' + esc(
      lead.length ? lead.join('. ') + '.' : 'No capability information was recorded.'
    ) + '</p>';

    function tagList(title, items) {
      if (!items.length) return '';
      return '<div class="ce-list-title">' + esc(title) + '</div><ul class="ce-list">' +
        items.map(function (item) {
          return '<li class="' + tagClass(item.status) + '">' + esc(item.label) + ' · ' + esc(item.status) + '</li>';
        }).join('') + '</ul>';
    }

    html += tagList('What was recovered', recovered);
    html += tagList('What is missing', missing);
    html += tagList('Not checked', unchecked);

    var limitations = limitationList(job);
    html += '<div class="ce-list-title">Known limitations</div>';
    html += limitations.length
      ? '<ul class="ce-url-list">' + limitations.map(function (item) { return '<li>' + esc(item) + '</li>'; }).join('') + '</ul>'
      : '<p class="ce-subtle">No known limitations were reported.</p>';

    var step = nextStep(job);
    if (step) html += '<p class="ce-next-step">' + esc(step) + '</p>';

    byId('recoveryReport').innerHTML = html;
  }

  function renderResources(html) {
    var urls = externalUrls(html);
    var node = byId('resourcesList');
    if (!urls.length) {
      node.innerHTML = '<p class="ce-subtle">No external addresses were found in the extracted HTML.</p>' +
        '<p class="ce-subtle">The preview runs in an isolated frame.</p>';
      return;
    }
    var shown = urls.slice(0, 8);
    node.innerHTML = '<p>This component loads files from these addresses. It may look different or break without an internet connection.</p>' +
      '<ul class="ce-url-list">' + shown.map(function (url) { return '<li>' + esc(url) + '</li>'; }).join('') + '</ul>' +
      (urls.length > shown.length
        ? '<p class="ce-subtle">And ' + (urls.length - shown.length) + ' more.</p>'
        : '');
  }

  function renderDiagnostics(job) {
    var result = getResult(job);
    var payload = {
      selectedStrategy: job.selectedStrategy || null,
      executedStrategy: job.executedStrategy || null,
      appliedStrategy: job.appliedStrategy || null,
      evidence: job.evidence || result.evidence || null,
      diagnostics: job.diagnostics || result.diagnostics || null,
      error: job.error || null,
      retryInfo: job.retryInfo || null
    };
    try {
      byId('diagnosticsOut').textContent = JSON.stringify(payload, null, 2);
    } catch (error) {
      byId('diagnosticsOut').textContent = 'Diagnostics could not be displayed.';
    }
  }

  function revokePreviewUrl() {
    if (state.previewUrl) {
      try { URL.revokeObjectURL(state.previewUrl); } catch (error) { /* ignore */ }
      state.previewUrl = null;
    }
  }

  function renderDetail(job) {
    var status = normaliseStatus(job.status);
    state.currentStatus = status;
    var html = getHtml(job);
    var urls = externalUrls(html);

    byId('detailHeading').textContent = nameOf(job);
    byId('detailMeta').innerHTML =
      '<span class="ce-status ' + statusClass(status) + '">' + esc(statusLabel(status)) + '</span> ' +
      esc(getHost(job.sourceUrl)) + ' · ' + esc(formatTime(job.updatedAt || job.createdAt));

    renderDetailsCard(job);
    renderRecoveryReport(job);
    renderResources(html);
    renderDiagnostics(job);

    var frame = byId('previewFrame');
    frame.srcdoc = html || '<!doctype html><html><body style="font-family:sans-serif;color:#64748b;padding:24px">No preview is available yet.</body></html>';
    var hasDataImage = /<img[^>]+src=["']data:image/i.test(html) || /url\(data:image/i.test(html);
    renderCapturedFrames(html);
    byId('previewNotice').textContent = hasDataImage
      ? 'This component contains a captured frame. Firefox cannot display embedded images inside the isolated preview — download it (Open in new tab) to view the frame; Chrome renders it here.'
      : (urls.length
        ? 'This preview loads files from external addresses. It may need an internet connection to look right.'
        : 'The preview runs in an isolated frame. Scripts in it cannot reach this page.');

    byId('exportCurrentBtn').disabled = !isEligible(job);
    var selectedEligible = Object.keys(state.selectedIds).filter(function (id) {
      return state.selectedIds[id] && isEligible(findJob(id));
    }).length;
    byId('exportSelectedMainBtn').disabled = selectedEligible === 0;
    byId('exportAllBtn').disabled = !state.jobs.some(isEligible);
    byId('saveLibraryBtn').disabled = !html || (status !== 'Completed' && status !== 'Partial');
    byId('detailRetryBtn').disabled = ['Failed', 'Partial', 'Cancelled'].indexOf(status) === -1;
    byId('detailCancelBtn').disabled = ACTIVE_STATUSES.indexOf(status) === -1;
    byId('detailDeleteBtn').disabled = false;
    byId('previewOpenBtn').disabled = !html;

    if (!byId('saveName').value) byId('saveName').value = nameOf(job);
    byId('exportReport').textContent = '';
  }

  function loadJob(id) {
    state.currentId = id;
    state.currentJob = null;
    state.currentStatus = null;
    revokePreviewUrl();
    byId('detailLoading').hidden = false;
    byId('detailMissing').hidden = true;
    byId('detailContent').hidden = true;
    renderJobList();

    send('suidJobGet', { operationId: id }).then(function (response) {
      byId('detailLoading').hidden = true;
      if (!response || response.success !== true || !response.job) {
        byId('detailMissing').hidden = false;
        return;
      }
      state.currentJob = response.job;
      byId('detailContent').hidden = false;
      renderDetail(response.job);
    });
  }

  /* ── Library ────────────────────────────────────────────── */

  function normaliseLibrary(response) {
    if (!response || response.success !== true) return [];
    var items = response.components || response.items || response.library || [];
    return Array.isArray(items) ? items : [];
  }

  function loadLibrary() {
    byId('libraryLoading').hidden = false;
    byId('libraryEmpty').hidden = true;
    byId('libraryList').innerHTML = '';
    send('suidLibraryList').then(function (response) {
      byId('libraryLoading').hidden = true;
      state.library = normaliseLibrary(response);
      renderLibrary();
    });
  }

  function renderLibrary() {
    var list = byId('libraryList');
    if (!state.library.length) {
      byId('libraryEmpty').hidden = false;
      byId('librarySummary').textContent = 'Saved components from your extractions.';
      return;
    }
    byId('libraryEmpty').hidden = true;
    byId('librarySummary').textContent = state.library.length + ' saved ' +
      (state.library.length === 1 ? 'component' : 'components') + '.';
    list.innerHTML = state.library.map(function (item, index) {
      var name = item.name || item.componentName || 'Untitled component';
      var id = item.componentId || item.id || '';
      var operationId = item.operationId || '';
      var meta = [getHost(item.sourceUrl), item.createdAt || item.savedAt ? formatTime(item.createdAt || item.savedAt) : '']
        .filter(Boolean).join(' · ');
      return '<div class="ce-library-row">' +
        '<div class="ce-library-main">' +
          '<div class="ce-library-name">' + esc(name) + '</div>' +
          '<div class="ce-library-meta">' + esc(meta || 'No source recorded') + '</div>' +
        '</div>' +
        (item.category ? '<span class="ce-library-cat">' + esc(item.category) + '</span>' : '') +
        '<button class="ce-btn ce-btn-quiet ce-btn-sm" type="button" data-lib-act="open" data-index="' + index + '"' + (operationId ? '' : ' disabled') + '>Open job</button>' +
        '<button class="ce-btn ce-btn-quiet ce-btn-sm" type="button" data-lib-act="export" data-index="' + index + '">Export</button>' +
        '<button class="ce-btn ce-btn-danger ce-btn-sm" type="button" data-lib-act="delete" data-index="' + index + '"' + (id ? '' : ' disabled') + '>Remove</button>' +
      '</div>';
    }).join('');
  }

  /* ── Export ─────────────────────────────────────────────── */

  function safeFilename(name, id) {
    var base = String(name || 'component').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 54) || 'component';
    var suffix = String(id || '').replace(/[^a-z0-9]/gi, '').slice(0, 8);
    return base + (suffix ? '-' + suffix : '') + '.html';
  }

  function uniqueFilename(name, id) {
    var base = safeFilename(name, id);
    var candidate = base;
    var index = 2;
    while (state.usedNames[candidate]) {
      candidate = base.replace(/\.html$/, '') + '-' + index + '.html';
      index++;
    }
    state.usedNames[candidate] = true;
    return candidate;
  }

  function downloadHtml(html, name, id) {
    var filename = uniqueFilename(name, id);
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 20000);
    return filename;
  }

  function exportJobs(jobs) {
    var exported = [];
    var skipped = [];

    jobs.forEach(function (job) {
      if (!job) return;
      var status = normaliseStatus(job.status);
      if (status === 'Failed') { skipped.push(nameOf(job) + ' (Failed)'); return; }
      if (ACTIVE_STATUSES.indexOf(status) !== -1) { skipped.push(nameOf(job) + ' (Still running)'); return; }
      if (!getHtml(job)) { skipped.push(nameOf(job) + ' (No HTML)'); return; }
      downloadHtml(getHtml(job), nameOf(job), job.operationId);
      exported.push(nameOf(job));
    });

    var message = 'Exported ' + exported.length + (exported.length === 1 ? ' component.' : ' components.');
    if (skipped.length) {
      message += ' Skipped ' + skipped.length + ': ' + skipped.slice(0, 4).join(', ') +
        (skipped.length > 4 ? ' and ' + (skipped.length - 4) + ' more' : '') + '.';
    }
    byId('exportReport').textContent = message;
    toast(message, exported.length === 0 && skipped.length > 0);
  }

  function exportCurrent() {
    if (state.view !== 'detail' || !state.currentJob) {
      toast('Open a component to export it.', true);
      return;
    }
    exportJobs([state.currentJob]);
  }

  function exportSelected() {
    var jobs = state.jobs.filter(function (job) { return !!state.selectedIds[job.operationId]; });
    if (!jobs.length) { toast('Select at least one extraction first.', true); return; }
    exportJobs(jobs);
  }

  function exportAll() {
    exportJobs(state.jobs);
  }

  /* ── Job actions ────────────────────────────────────────── */

  function handleRowAction(action, id) {
    var job = findJob(id);
    if (!job) return;

    if (action === 'open') { navigate('detail', id); return; }

    if (action === 'cancel') {
      confirmAction('Stop this extraction?', nameOf(job) + ' will stop where it is. You can retry it later.', 'Stop extraction')
        .then(function (ok) {
          if (!ok) return;
          send('suidJobCancel', { operationId: id }).then(function (response) {
            toast(isOk(response) ? 'Extraction stopped.' : 'Could not stop this extraction.', !(isOk(response)));
            refreshJobs();
          });
        });
      return;
    }

    if (action === 'retry') {
      send('suidJobRetry', { operationId: id }).then(function (response) {
        toast(isOk(response) ? 'Retry started.' : 'Could not retry this extraction.', !(isOk(response)));
        refreshJobs();
      });
      return;
    }

    if (action === 'delete') {
      confirmAction('Delete this extraction?', nameOf(job) + ' will be removed from the list. This cannot be undone.', 'Delete extraction')
        .then(function (ok) {
          if (!ok) return;
          var rows = byId('jobList').querySelectorAll('.ce-job-row');
          for (var i = 0; i < rows.length; i++) {
            if (rows[i].getAttribute('data-id') === String(id)) {
              rows[i].classList.add('is-deleting');
              break;
            }
          }
          send('suidJobDelete', { operationId: id }).then(function (response) {
            toast(isOk(response) ? 'Extraction deleted.' : 'Could not delete this extraction.', !(isOk(response)));
            if (isOk(response) && String(id) === String(state.currentId)) navigate('overview');
            refreshJobs();
          });
        });
    }
  }

  function saveToLibrary() {
    if (!state.currentJob) { toast('Open a component to save it.', true); return; }
    var name = byId('saveName').value.trim() || nameOf(state.currentJob);
    var category = byId('saveCategory').value.trim() || 'Unsorted';
    send('suidLibrarySave', {
      operationId: state.currentJob.operationId,
      name: name,
      category: category
    }).then(function (response) {
      toast(isOk(response) ? 'Saved to Component Library.' : 'Could not save this component.', !(isOk(response)));
    });
  }

  function clearHistory() {
    confirmAction('Clear extraction history?', 'Past extractions will be removed. Saved library components are kept.', 'Clear history')
      .then(function (ok) {
        if (!ok) return;
        send('suidClearHistory').then(function (response) {
          toast(isOk(response) ? 'History cleared.' : 'Could not clear history.', !(isOk(response)));
          if (state.view === 'detail') navigate('overview');
          refreshJobs();
        });
      });
  }

  function deleteAllData() {
    confirmAction('Delete all data?', 'This removes every extraction and saved library component. It cannot be undone.', 'Delete all data')
      .then(function (ok) {
        if (!ok) return;
        send('suidDeleteAllData').then(function (response) {
          toast(isOk(response) ? 'All data deleted.' : 'Could not delete data.', !(isOk(response)));
          if (state.view === 'detail') navigate('overview');
          refreshJobs();
          loadLibrary();
        });
      });
  }

  /* ── Refresh and polling ────────────────────────────────── */

  function schedulePoll() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    var hasActive = state.jobs.some(function (job) {
      return ACTIVE_STATUSES.indexOf(normaliseStatus(job.status)) !== -1;
    });
    if (!hasActive) return;
    state.pollTimer = setTimeout(function () {
      refreshJobs().then(schedulePoll);
    }, 4000);
  }

  function refreshJobs() {
    return send('suidJobsList').then(function (response) {
      if (!response || response.success !== true || !Array.isArray(response.jobs)) {
        byId('overviewSummary').textContent = 'Could not load your jobs. Try again.';
        return;
      }
      state.jobs = response.jobs;

      var existingIds = {};
      state.jobs.forEach(function (job) { existingIds[String(job.operationId)] = true; });
      Object.keys(state.selectedIds).forEach(function (id) {
        if (!existingIds[id]) delete state.selectedIds[id];
      });

      if (state.currentId) {
        var found = findJob(state.currentId);
        if (found) {
          state.currentJob = Object.assign({}, state.currentJob || {}, found, {
            result: (state.currentJob && state.currentJob.result) || found.result,
            evidence: (state.currentJob && state.currentJob.evidence) || found.evidence,
            diagnostics: (state.currentJob && state.currentJob.diagnostics) || found.diagnostics
          });
          var newStatus = normaliseStatus(found.status);
          if (state.view === 'detail' && !byId('detailContent').hidden && newStatus !== state.currentStatus) {
            renderDetail(state.currentJob);
          }
        } else if (state.view === 'detail') {
          navigate('overview');
        }
      }

      renderJobList();
      renderOverview();
      updateSelectionUI();
      schedulePoll();
    });
  }

  /* ── Event wiring ───────────────────────────────────────── */

  function wireEvents() {
    window.addEventListener('hashchange', renderFromHash);

    document.querySelectorAll('.ce-tab').forEach(function (tab) {
      tab.addEventListener('click', function () { navigate(tab.getAttribute('data-view')); });
    });

    byId('sidebarToggle').addEventListener('click', function () {
      var sidebar = byId('sidebar');
      var open = sidebar.classList.toggle('is-open');
      this.setAttribute('aria-expanded', String(open));
    });
    byId('sidebarClose').addEventListener('click', function () { byId('sidebar').classList.remove('is-open'); });

    byId('jobSearch').addEventListener('input', function () {
      state.query = this.value;
      state.focusIndex = 0;
      renderJobList();
    });
    byId('statusFilter').addEventListener('change', function () {
      state.filter = this.value;
      state.focusIndex = 0;
      renderJobList();
    });
    byId('sortOrder').addEventListener('change', function () {
      state.sort = this.value;
      state.focusIndex = 0;
      renderJobList();
    });

    byId('jobList').addEventListener('click', function (event) {
      var check = event.target.closest('[data-check]');
      if (check) {
        event.stopPropagation();
        toggleSelect(check.getAttribute('data-check'));
        return;
      }
      var button = event.target.closest('[data-act]');
      if (button) {
        event.stopPropagation();
        handleRowAction(button.getAttribute('data-act'), button.getAttribute('data-id'));
        return;
      }
      var row = event.target.closest('.ce-job-row');
      if (row) {
        var jobs = filteredJobs();
        for (var i = 0; i < jobs.length; i++) {
          if (String(jobs[i].operationId) === String(row.getAttribute('data-id'))) state.focusIndex = i;
        }
        navigate('detail', row.getAttribute('data-id'));
      }
    });

    byId('recentList').addEventListener('click', function (event) {
      var row = event.target.closest('[data-id]');
      if (row) navigate('detail', row.getAttribute('data-id'));
    });
    byId('recentList').addEventListener('keydown', function (event) {
      if (event.key !== 'Enter') return;
      var row = event.target.closest('[data-id]');
      if (row) { event.preventDefault(); navigate('detail', row.getAttribute('data-id')); }
    });

    byId('selectComponentBtn').addEventListener('click', function () {
      var button = this;
      var label = button.textContent;
      button.disabled = true;
      button.textContent = 'Selecting…';
      send('suidSelectComponent').then(function () {
        button.disabled = false;
        button.textContent = label;
      });
    });
    byId('overviewStartBtn').addEventListener('click', function () { byId('selectComponentBtn').click(); });
    byId('refreshBtn').addEventListener('click', function () { refreshJobs(); });

    byId('backBtn').addEventListener('click', function () { navigate('overview'); });
    byId('missingBackBtn').addEventListener('click', function () { navigate('overview'); });

    byId('detailRetryBtn').addEventListener('click', function () {
      if (!state.currentJob) return;
      this.disabled = true;
      this.textContent = 'Retrying…';
      var button = this;
      send('suidJobRetry', { operationId: state.currentJob.operationId }).then(function (response) {
        button.textContent = 'Retry';
        button.disabled = false;
        toast(isOk(response) ? 'Retry started.' : 'Could not retry this extraction.', !(isOk(response)));
        refreshJobs();
      });
    });
    byId('detailCancelBtn').addEventListener('click', function () {
      if (state.currentJob) handleRowAction('cancel', state.currentJob.operationId);
    });
    byId('detailDeleteBtn').addEventListener('click', function () {
      if (state.currentJob) handleRowAction('delete', state.currentJob.operationId);
    });

    byId('previewReloadBtn').addEventListener('click', function () {
      var frame = byId('previewFrame');
      var src = frame.srcdoc;
      frame.srcdoc = '';
      frame.srcdoc = src;
    });
    byId('previewOpenBtn').addEventListener('click', function () {
      if (!state.currentJob) return;
      var job = state.currentJob;
      var html = getHtml(job);
      if (!html) { toast('There is no HTML to open yet.', true); return; }
      // A blob URL opened in a tab inherits the EXTENSION origin, which would
      // give untrusted extracted content access to extension APIs. Download
      // instead: the file opens with its own origin and the embedded frames
      // (data: URLs) render — Firefox cannot display them inside the sandbox.
      downloadHtml(html, nameOf(job), job.operationId);
      toast('Downloaded. Open the file to view the full component.');
    });

    byId('exportCurrentBtn').addEventListener('click', exportCurrent);
    byId('exportSelectedBtn').addEventListener('click', exportSelected);
    byId('exportSelectedMainBtn').addEventListener('click', exportSelected);
    byId('exportAllBtn').addEventListener('click', exportAll);
    byId('saveLibraryBtn').addEventListener('click', saveToLibrary);

    byId('libraryList').addEventListener('click', function (event) {
      var button = event.target.closest('[data-lib-act]');
      if (!button) return;
      var item = state.library[Number(button.getAttribute('data-index'))];
      if (!item) return;
      var action = button.getAttribute('data-lib-act');
      if (action === 'open' && item.operationId) {
        navigate('detail', item.operationId);
      } else if (action === 'export') {
        var html = getHtml(item);
        if (!html) { toast('No HTML is stored with this saved component.', true); return; }
        downloadHtml(html, item.name || item.componentName || 'component', item.operationId || item.componentId || item.id);
        toast('Component exported.');
      } else if (action === 'delete') {
        var id = item.componentId || item.id;
        if (!id) return;
        confirmAction('Remove this saved component?', 'It will be removed from the Component Library. The extraction itself is kept.', 'Remove')
          .then(function (ok) {
            if (!ok) return;
            send('suidLibraryDelete', { componentId: id }).then(function (response) {
              toast(isOk(response) ? 'Removed from Component Library.' : 'Could not remove this component.', !(isOk(response)));
              loadLibrary();
            });
          });
      }
    });

    byId('settingsClearBtn').addEventListener('click', clearHistory);
    byId('settingsDeleteBtn').addEventListener('click', deleteAllData);

    byId('confirmOk').addEventListener('click', function () { closeConfirm(true); });
    byId('confirmCancel').addEventListener('click', function () { closeConfirm(false); });
    byId('confirmOverlay').addEventListener('click', function (event) {
      if (event.target === this) closeConfirm(false);
    });

    document.addEventListener('keydown', function (event) {
      if (state.confirmResolver) {
        if (event.key === 'Escape') { event.preventDefault(); closeConfirm(false); }
        return;
      }

      var tag = ((event.target && event.target.tagName) || '').toLowerCase();
      var typing = tag === 'input' || tag === 'textarea' || tag === 'select' ||
        (event.target && event.target.isContentEditable);

      if (event.key === '/' && !typing) {
        event.preventDefault();
        byId('jobSearch').focus();
        return;
      }
      if (event.key === '?' && !typing) {
        event.preventDefault();
        navigate('settings');
        byId('keyboardHelp').open = true;
        byId('keyboardHelp').querySelector('summary').focus();
        return;
      }
      if (typing) {
        if (event.key === 'Escape') {
          if (event.target.value !== undefined) event.target.value = '';
          state.query = '';
          state.focusIndex = 0;
          renderJobList();
          event.target.blur();
        }
        return;
      }
      if (event.key === 'Enter' && (tag === 'button' || tag === 'summary' || tag === 'a')) return;
      if (event.key === 'Escape') {
        if (state.query) {
          state.query = '';
          byId('jobSearch').value = '';
          renderJobList();
        } else if (state.view !== 'overview') {
          navigate('overview');
        }
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        moveFocus(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (event.key === 'Enter') {
        var jobs = filteredJobs();
        if (jobs[state.focusIndex]) navigate('detail', jobs[state.focusIndex].operationId);
        return;
      }
      if (event.key === 'x' || event.key === 'X') {
        var selectedJob = filteredJobs()[state.focusIndex];
        if (selectedJob) toggleSelect(selectedJob.operationId);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        var targetJob = filteredJobs()[state.focusIndex];
        if (targetJob) { event.preventDefault(); handleRowAction('delete', targetJob.operationId); }
        return;
      }
      if (event.key === 'r' || event.key === 'R') { refreshJobs(); return; }
      if (event.key === 'e' || event.key === 'E') { exportCurrent(); }
    });

    if (chrome && chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener(function (request) {
        if (!request) return;
        if (request.action === 'workspaceNavigate' && request.view) {
          navigate(request.view);
        }
        if (request.action === 'suidJobsChanged' || request.action === 'suidJobUpdated') {
          refreshJobs();
        }
      });
    }
  }

  /* ── Init ───────────────────────────────────────────────── */

  document.addEventListener('DOMContentLoaded', function () {
    wireEvents();
    refreshJobs();

    storageGet('suidWorkspaceRequestedView').then(function (view) {
      storageRemove('suidWorkspaceRequestedView');
      var target = ['overview', 'library', 'settings'].indexOf(view) !== -1 ? view : 'overview';
      if (!location.hash || location.hash === '#') {
        location.hash = target;
      } else if (parseHash().view === 'overview' && target !== 'overview') {
        location.hash = target;
      } else {
        renderFromHash();
      }
    });
  });
})();
