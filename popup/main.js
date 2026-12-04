/* Component Extractor — popup controller.
 * Counts and next actions only. No HTML, CSS, strategy or shader content lives here. */
(function () {
  'use strict';

  var ACTIVE_STATUSES = [
    'Queued', 'Processing', 'Awaiting Reload', 'Awaiting Calibration', 'Validating'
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
    'Cancelled': 'Cancelled'
  };

  function byId(id) { return document.getElementById(id); }

  // Firefox suspends the non-persistent background after a short idle window;
  // a message sent while it is down fails with "Receiving end does not exist"
  // and the restarted page answers the retry. Chrome answers the first
  // attempt, so the retry is inert there.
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

  function storageSet(key, value) {
    return new Promise(function (resolve) {
      var payload = {};
      payload[key] = value;
      try {
        chrome.storage.local.set(payload, resolve);
      } catch (error) {
        resolve();
      }
    });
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

  function statusLabel(status) {
    return STATUS_LABELS[status] || String(status || 'Unknown');
  }

  function countBy(jobs, list) {
    return jobs.filter(function (job) {
      return list.indexOf(normaliseStatus(job && job.status)) !== -1;
    }).length;
  }

  function showOnly(id) {
    ['stateIdle', 'stateActive', 'stateCompleted'].forEach(function (name) {
      var node = byId(name);
      if (node) node.hidden = name !== id;
    });
  }

  function setText(id, value) {
    var node = byId(id);
    if (node) node.textContent = String(value);
  }

  function render(jobs, loadFailed) {
    if (loadFailed) {
      showOnly('stateIdle');
      setText('idleCount', '0 previous extractions.');
      setText('ceHint', 'Could not load your jobs. Open Workspace to try again.');
      return;
    }

    var normalised = jobs.map(function (job) {
      return {
        status: normaliseStatus(job && job.status),
        updatedAt: (job && (job.updatedAt || job.createdAt)) || 0
      };
    });

    var activeCount = countBy(normalised, ACTIVE_STATUSES);

    if (activeCount > 0) {
      showOnly('stateActive');
      setText('activeQueued', countBy(normalised, ['Queued']));
      setText('activeProcessing', countBy(normalised, ['Processing', 'Awaiting Reload', 'Awaiting Calibration', 'Validating']));
      setText('activeFinished', countBy(normalised, ['Completed']));
      var latest = normalised.slice().sort(function (a, b) {
        return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
      })[0];
      setText('lastStatus', latest ? statusLabel(latest.status) : '—');
      setText('ceHint', 'Open Workspace to follow progress or export finished work.');
      return;
    }

    if (jobs.length > 0) {
      showOnly('stateCompleted');
      setText('doneCompleted', countBy(normalised, ['Completed']));
      setText('donePartial', countBy(normalised, ['Partial']));
      setText('doneFailed', countBy(normalised, ['Failed']));
      setText('ceHint', 'Open Workspace to review and export your extractions.');
      return;
    }

    showOnly('stateIdle');
    setText('idleCount', '0 previous extractions.');
    setText('ceHint', 'Everything you extract is kept in Workspace.');
  }

  function openWorkspace(view) {
    var target = view || 'overview';
    storageSet('suidWorkspaceRequestedView', target).then(function () {
      return send('suidOpenWorkspace', { view: target });
    }).then(function (response) {
      // Additive page-to-page handoff. The Workspace listens for this; the backend
      // contract remains unchanged if it ignores the extra field.
      try {
        chrome.runtime.sendMessage({ action: 'workspaceNavigate', view: target }, function () {
          if (chrome.runtime.lastError) { /* Workspace may not be open yet; storage handoff covers it. */ }
        });
      } catch (error) { /* storage handoff covers this case */ }
      return response;
    });
  }

  function startSelection(button) {
    if (!button || button.disabled) return;
    var original = button.textContent;
    button.disabled = true;
    button.textContent = 'Selecting…';
    send('suidSelectComponent').then(function (response) {
      if (isOk(response)) {
        window.close();
        return;
      }
      button.disabled = false;
      button.textContent = original;
      var reason = response && response.error ? response.error : 'Could not start selection';
      setText('ceHint', reason + '. Open Workspace to try again.');
    });
  }

  function confirmSimple(message) {
    return typeof window.confirm === 'function' ? window.confirm(message) : true;
  }

  function wireSettings() {
    var settingsBtn = byId('settingsBtn');
    var panel = byId('settingsPanel');
    if (!settingsBtn || !panel) return;

    settingsBtn.addEventListener('click', function () {
      var opening = panel.hidden;
      panel.hidden = !opening;
      settingsBtn.setAttribute('aria-expanded', String(opening));
    });

    byId('workspaceSettingsBtn').addEventListener('click', function () {
      openWorkspace('settings');
    });

    byId('clearHistoryBtn').addEventListener('click', function () {
      if (!confirmSimple('Clear extraction history? Saved library components are kept.')) return;
      send('suidClearHistory').then(function (response) {
        if (isOk(response)) {
          refresh();
        } else {
          window.alert('Could not clear history. Try again from Workspace.');
        }
      });
    });

    byId('deleteAllBtn').addEventListener('click', function () {
      if (!confirmSimple('Delete all Component Extractor data? This includes saved library components and cannot be undone.')) return;
      send('suidDeleteAllData').then(function (response) {
        if (isOk(response)) {
          refresh();
        } else {
          window.alert('Could not delete data. Try again from Workspace.');
        }
      });
    });
  }

  function refresh() {
    return send('suidJobsList').then(function (response) {
      if (!response || response.success !== true || !Array.isArray(response.jobs)) {
        render([], true);
        return;
      }
      render(response.jobs, false);
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    wireSettings();

    byId('openWorkspaceBtn').addEventListener('click', function () { openWorkspace('overview'); });
    byId('libraryBtn').addEventListener('click', function () { openWorkspace('library'); });
    byId('idleSelectBtn').addEventListener('click', function () { startSelection(this); });
    byId('activeSelectBtn').addEventListener('click', function () { startSelection(this); });
    byId('doneSelectBtn').addEventListener('click', function () { startSelection(this); });

    refresh();
  });
})();
