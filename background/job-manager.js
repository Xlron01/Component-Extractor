// Single reusable background Job Manager for SUID extractions.
// Concurrency is exactly 1: one serialized drain loop owns extraction dispatch.
// Loadable via importScripts() or require().
(function (root) {
  'use strict';
  if (root.SuidJobs) return;

  const security = root.SuidSecurity ||
    (typeof require === 'function' ? require('./security.js') : null);

  const STATUS = Object.freeze({
    Queued: 'Queued',
    Processing: 'Processing',
    AwaitingReload: 'Awaiting Reload',
    AwaitingCalibration: 'Awaiting Calibration',
    Validating: 'Validating',
    Completed: 'Completed',
    Partial: 'Partial',
    Failed: 'Failed',
    Cancelled: 'Cancelled'
  });

  // Explicit transition table. Anything not listed here is an invalid state
  // transition and is rejected rather than silently mutating the job.
  const TRANSITIONS = Object.freeze({
    [STATUS.Queued]: [STATUS.Processing, STATUS.Failed, STATUS.Cancelled],
    [STATUS.Processing]: [STATUS.Validating, STATUS.AwaitingReload,
      STATUS.AwaitingCalibration, STATUS.Completed, STATUS.Partial,
      STATUS.Failed, STATUS.Cancelled],
    [STATUS.AwaitingReload]: [STATUS.Processing, STATUS.Validating,
      STATUS.Failed, STATUS.Cancelled],
    [STATUS.AwaitingCalibration]: [STATUS.Processing, STATUS.Validating,
      STATUS.Failed, STATUS.Cancelled],
    [STATUS.Validating]: [STATUS.Completed, STATUS.Partial, STATUS.Failed,
      STATUS.Cancelled],
    [STATUS.Completed]: [STATUS.Queued],
    [STATUS.Partial]: [STATUS.Queued],
    [STATUS.Failed]: [STATUS.Queued],
    [STATUS.Cancelled]: [STATUS.Queued]
  });

  const TERMINAL = new Set([STATUS.Completed, STATUS.Partial, STATUS.Failed, STATUS.Cancelled]);
  const INJECT_FILES = ['content/extractor.js', 'content/pointer-response.js',
    'content/spec.js', 'content/intelligence-core.js', 'content/intelligence.js', 'content/inspector.js'];

  function nowIso() { return new Date().toISOString(); }
  function keyFor(prefix) {
    return (root.crypto && typeof root.crypto.randomUUID === 'function')
      ? prefix + '-' + root.crypto.randomUUID()
      : prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function redact(value) {
    return security ? security.redactText(String(value == null ? '' : value)) : String(value || '');
  }
  const isTerminal = status => TERMINAL.has(status);

  function addDiagnostic(job, value, options) {
    const limit = options && options.maxDiagnostics || 20;
    job.diagnostics = Array.isArray(job.diagnostics) ? job.diagnostics : [];
    job.diagnostics.push({ at: nowIso(), message: redact(value).slice(0, 300) });
    if (job.diagnostics.length > limit) job.diagnostics.shift();
    return job;
  }

  function transition(job, next, note, options) {
    const allowed = TRANSITIONS[job.status] || [];
    if (allowed.indexOf(next) === -1) {
      throw new Error('Invalid transition: ' + job.status + ' -> ' + next);
    }
    job.status = next;
    job.updatedAt = nowIso();
    if (note) addDiagnostic(job, note, options);
    return job;
  }

  function mapResultStatus(value) {
    const status = String(value == null ? '' : value);
    if (/fail|error/i.test(status)) return STATUS.Failed;
    if (/requires.?reload|awaiting.?reload/i.test(status)) return STATUS.AwaitingReload;
    if (/partial|static|not.?recovered/i.test(status)) return STATUS.Partial;
    return STATUS.Completed;
  }

  function samePage(liveUrl, recordedUrl) {
    if (!recordedUrl || recordedUrl === '[invalid-url]') return true;
    if (!liveUrl) return false;
    return security ? security.redactUrl(liveUrl) === recordedUrl : String(liveUrl) === recordedUrl;
  }

  // chrome APIs are callback-based in older MV3 builds and promise-based in
  // newer ones. These helpers accept both shapes.
  function callWithCallback(api, args, extractor, fallback) {
    return new Promise(resolve => {
      if (!api) { resolve(fallback); return; }
      let settled = false;
      const done = value => { if (!settled) { settled = true; resolve(value); } };
      const wrappedArgs = args.concat([response => {
        const last = api.runtime && api.runtime.lastError;
        done(last ? { __chromeError: last.message || 'chrome error' } : extractor(response));
      }]);
      try {
        const maybe = api.apply(null, wrappedArgs);
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(value => done(extractor(value))).catch(err => done({ __chromeError: err.message }));
        }
      } catch (err) { done({ __chromeError: err.message }); }
    });
  }

  function sendMessageToTab(chromeApi, tabId, message, options) {
    if (!chromeApi || !chromeApi.tabs || !chromeApi.tabs.sendMessage) {
      return Promise.resolve({ success: true });
    }
    // The message is delivered to EVERY frame in the tab unless a frameId is
    // given. Extraction dispatch must reach exactly one frame (the one holding
    // the selected element) — including the MAIN frame (frameId 0): a page with
    // embedded iframes otherwise lets a foreign frame answer
    // 'Target element no longer present' and race the real result away.
    const args = options && Number.isInteger(options.frameId)
      ? [tabId, message, { frameId: options.frameId }]
      : [tabId, message];
    return callWithCallback(chromeApi.tabs.sendMessage.bind(chromeApi.tabs),
      args, response => response || { success: true }, { success: true })
      .then(response => {
        if (response && response.__chromeError) {
          return { success: false, error: response.__chromeError };
        }
        return response || { success: true };
      });
  }

  function sendRuntimeMessage(chromeApi, message) {
    if (!chromeApi || !chromeApi.runtime || !chromeApi.runtime.sendMessage) return;
    try {
      const maybe = chromeApi.runtime.sendMessage(message, () => {});
      if (maybe && typeof maybe.catch === 'function') maybe.catch(() => {});
    } catch (_) { /* notifications are best-effort */ }
  }

  function getTab(chromeApi, tabId) {
    if (!chromeApi || !chromeApi.tabs || !chromeApi.tabs.get) return Promise.resolve(null);
    return callWithCallback(chromeApi.tabs.get.bind(chromeApi.tabs), [tabId],
      tab => tab || null, null).then(tab => {
      if (tab && tab.__chromeError) return null;
      return tab;
    });
  }

  function isWorkspaceUrl(url) {
    try {
      const parsed = security ? security.parseUrl(url) : new URL(String(url));
      if (!parsed) return false;
      return /(?:^|\/)workspace\/index\.html$/.test(parsed.pathname) || String(url).indexOf('/workspace/index.html') !== -1;
    } catch (_) { return false; }
  }

  function create(options) {
    const opts = options || {};
    const chromeApi = opts.chrome || (typeof chrome !== 'undefined' ? chrome : null);
    const hooks = opts.hooks || {};
    const resultTimeoutMs = opts.resultTimeoutMs || 120000;

    const manager = {
      STATUS, TRANSITIONS, transition, mapResultStatus,
      _jobs: new Map(),
      _queue: [],
      _chain: Promise.resolve(),
      _scheduled: false,
      _waiting: new Map(),
      _earlyResults: new Map(),
      _workspaceLock: null,
      options: opts
    };

    function storage() {
      if (opts.storage) return opts.storage;
      if (opts.createStorage) return opts.createStorage();
      if (root.SuidStorage && root.SuidStorage.store) return root.SuidStorage.store;
      throw new Error('No storage configured for SuidJobs');
    }

    function remember(job) {
      manager._jobs.set(job.operationId, job);
      return job;
    }

    async function lookup(operationId) {
      if (manager._jobs.has(operationId)) return manager._jobs.get(operationId);
      return storage().getJob(operationId);
    }

    async function persist(job) {
      await storage().saveJob(job);
      sendRuntimeMessage(chromeApi, { action: 'suidJobUpdated', job });
      return job;
    }

    // ── Serialized drain loop (concurrency = 1) ────────────────────────────────
    manager._schedule = function schedule() {
      if (manager._scheduled) return;
      manager._scheduled = true;
      manager._chain = manager._chain.then(() => manager._drainLoop()).catch(() => {
        manager._scheduled = false;
      });
    };

    manager._drainLoop = async function drainLoop() {
      for (;;) {
        // Reset before each read so an enqueue that happens during execute()
        // is still observed by this loop (no lost wakeups).
        manager._scheduled = false;
        const job = manager._queue.find(item => item.status === STATUS.Queued);
        if (!job) return;
        manager._scheduled = true;
        try { await manager._execute(job); }
        catch (err) { await manager.fail(job, err && err.message || String(err)); }
      }
    };

    manager._validateSource = async function validateSource(job) {
      if (job.sourceTabId == null) return;
      const tab = await getTab(chromeApi, job.sourceTabId);
      if (!tab) throw new Error('Source tab closed');
      if (!samePage(tab.url || tab.pendingUrl || '', job.sourceUrl)) {
        throw new Error('Source tab navigated');
      }
    };

    manager._execute = async function execute(job) {
      transition(job, STATUS.Processing, 'dispatching to source tab');
      await persist(job);

      try {
        await manager._validateSource(job);
        // Exactly-once: dispatch only to the frame that owns the target
        // (sourceFrameId is always an integer — 0 for the main frame).
        const response = await sendMessageToTab(chromeApi, job.sourceTabId, {
          action: 'suidRunJob',
          operationId: job.operationId,
          targetId: job.targetId || null
        }, { frameId: Number.isInteger(job.sourceFrameId) ? job.sourceFrameId : 0 });
        if (response && response.__chromeError) throw new Error(response.__chromeError);
        if (response && response.success === false && response.error) {
          throw new Error(response.error);
        }
      } catch (err) {
        await manager.fail(job, 'Dispatch failed: ' + (err && err.message || err));
        return;
      }

      await manager._waitForResult(job);
    };

    manager._waitForResult = function waitForResult(job) {
      const early = manager._earlyResults.get(job.operationId);
      if (early) {
        manager._earlyResults.delete(job.operationId);
        return manager._applyResult(job, early);
      }
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          manager._waiting.delete(job.operationId);
          manager.fail(job, 'Extraction timed out').then(() => resolve({ success: false }));
        }, resultTimeoutMs);
        manager._waiting.set(job.operationId, { resolve, timer });
      });
    };

    manager._applyResult = async function applyResult(job, request) {
      try {
        if (request.status === STATUS.Failed || request.error) {
          await manager.fail(job, request.error || 'Extraction failed');
          return { success: false, error: job.error };
        }

        const result = request.result || {};
        if (job.status !== STATUS.Validating && job.status !== STATUS.AwaitingReload &&
            job.status !== STATUS.AwaitingCalibration) {
          transition(job, STATUS.Validating, 'validating extraction result');
        }

        const finalStatus = mapResultStatus(request.status || result.status);
        transition(job, finalStatus, 'result accepted');

        job.result = result;
        const execution = result.evidence && result.evidence.strategyToExecution;
        const selected = result.strategy && result.strategy.selected;
        job.selectedStrategy = selected && (selected.strategy || selected) || job.selectedStrategy;
        job.executedStrategy = execution && Array.isArray(execution.executed)
          ? execution.executed.slice() : job.executedStrategy;
        job.appliedStrategy = execution && Array.isArray(execution.applied)
          ? execution.applied.slice() : job.appliedStrategy;

        const evidenceItems = Array.isArray(request.evidence) ? request.evidence
          : (result.evidence ? [result.evidence] : []);
        for (const item of evidenceItems) {
          const entry = Object.assign({ operationId: job.operationId, at: nowIso() }, item);
          job.evidence.push(entry);
          await storage().appendEvidence(entry);
        }
        const reasons = Array.isArray(result.failureReasons) ? result.failureReasons : [];
        reasons.slice(0, 5).forEach(reason => addDiagnostic(job, reason));
        await storage().saveResult(job.operationId, result);
        await persist(job);
        return { success: true, job };
      } finally {
        const waiter = manager._waiting.get(job.operationId);
        if (waiter) {
          clearTimeout(waiter.timer);
          manager._waiting.delete(job.operationId);
          waiter.resolve({ success: true });
        }
      }
    };

    // ── Public job API ─────────────────────────────────────────────────────────
    manager.list = async function list() {
      return { success: true, jobs: await storage().listJobs() };
    };

    manager.get = async function get(operationId) {
      const job = await lookup(operationId);
      if (!job) return { success: false, error: 'Job not found' };
      return { success: true, job };
    };

    manager.enqueue = async function enqueue(request, sender) {
      const req = request || {};
      const tabId = Number.isInteger(req.sourceTabId) ? req.sourceTabId
        : (sender && sender.tab && sender.tab.id != null ? sender.tab.id : null);
      const frameId = Number.isInteger(req.sourceFrameId) ? req.sourceFrameId
        : (sender && Number.isInteger(sender.frameId) ? sender.frameId : 0);
      const rawUrl = req.sourceUrl || (sender && sender.tab && sender.tab.url) || '';
      // Frame identity is recorded separately and NEVER validated against the
      // tab: a frame URL is evidence/correlation data. The trusted job URL is
      // the TAB url (caller-provided only when the caller is the top document,
      // otherwise the sender's tab url fills it). See BUGFIX-IFRAME-IDENTITY-01.
      const rawFrameUrl = req.frameUrl || '';
      const at = nowIso();
      const job = {
        // operationId is always minted here — never taken from a caller — so
        // it stays unique and is never used as a name or array index.
        operationId: keyFor('op'),
        sourceTabId: tabId,
        sourceFrameId: frameId,
        sourceUrl: security ? security.redactUrl(rawUrl) : String(rawUrl).split(/[?#]/)[0],
        frameUrl: rawFrameUrl ? (security ? security.redactUrl(rawFrameUrl)
          : String(rawFrameUrl).split(/[?#]/)[0]) : null,
        componentName: String(req.componentName || 'Component').slice(0, 200),
        componentIdentity: String(req.componentIdentity || req.componentName || 'unknown').slice(0, 300),
        targetId: req.targetId || null,
        createdAt: at, updatedAt: at,
        status: STATUS.Queued,
        selectedStrategy: null, executedStrategy: null, appliedStrategy: null,
        result: null, evidence: [], diagnostics: [], error: null,
        retryInfo: { attempts: 0, history: [] }
      };
      remember(job);
      manager._queue.push(job);
      await persist(job);
      manager._schedule();
      return { success: true, job };
    };

    manager.fail = async function fail(job, message) {
      if (!job || isTerminal(job.status)) return job;
      try {
        if (job.status !== STATUS.Processing &&
            job.status !== STATUS.AwaitingReload &&
            job.status !== STATUS.AwaitingCalibration &&
            job.status !== STATUS.Validating) {
          transition(job, STATUS.Processing, 'preparing failure');
        }
        transition(job, STATUS.Failed, 'failed');
      } catch (_) { /* already terminal */ }
      job.error = redact(message || 'Extraction failed').slice(0, 500);
      addDiagnostic(job, job.error);
      await persist(job);
      const waiter = manager._waiting.get(job.operationId);
      if (waiter) {
        clearTimeout(waiter.timer);
        manager._waiting.delete(job.operationId);
        waiter.resolve({ success: false, error: job.error });
      }
      return job;
    };

    manager.cancel = async function cancel(operationId) {
      const job = await lookup(operationId);
      if (!job) return { success: false, error: 'Job not found' };
      if (!isTerminal(job.status)) {
        transition(job, STATUS.Cancelled, 'cancelled by user');
      }
      manager._queue = manager._queue.filter(item => item.operationId !== operationId);
      const waiter = manager._waiting.get(operationId);
      if (waiter) {
        clearTimeout(waiter.timer);
        manager._waiting.delete(operationId);
        waiter.resolve({ cancelled: true });
      }
      manager._earlyResults.delete(operationId);

      if (typeof hooks.onCancel === 'function') {
        try { await hooks.onCancel(job); } catch (_) {}
      } else {
        if (job.sourceTabId != null) {
          await sendMessageToTab(chromeApi, job.sourceTabId, { action: 'stopInspector' });
        }
        if (typeof hooks.detach === 'function') {
          try { await hooks.detach(); } catch (_) {}
        }
      }
      await persist(job);
      return { success: true, job };
    };

    manager.retry = async function retry(operationId) {
      const job = await lookup(operationId);
      if (!job) return { success: false, error: 'Job not found' };
      if (!isTerminal(job.status)) {
        return { success: false, error: 'Only finished jobs can be retried' };
      }
      const previousStatus = job.status;
      transition(job, STATUS.Queued, 'retry requested');
      job.retryInfo = job.retryInfo && typeof job.retryInfo === 'object'
        ? job.retryInfo : { attempts: 0, history: [] };
      job.retryInfo.attempts = (job.retryInfo.attempts || 0) + 1;
      job.retryInfo.history = Array.isArray(job.retryInfo.history) ? job.retryInfo.history : [];
      job.retryInfo.history.push({ at: nowIso(), from: previousStatus, error: job.error });
      job.error = null;
      // Evidence intentionally kept: retries append, never discard observations.
      await persist(job);
      manager._queue.push(job);
      manager._schedule();
      return { success: true, job };
    };

    manager.delete = async function deleteJob(operationId) {
      manager._queue = manager._queue.filter(item => item.operationId !== operationId);
      manager._jobs.delete(operationId);
      const waiter = manager._waiting.get(operationId);
      if (waiter) {
        clearTimeout(waiter.timer);
        manager._waiting.delete(operationId);
        waiter.resolve({ cancelled: true });
      }
      await storage().deleteJob(operationId);
      return { success: true, operationId };
    };

    manager.handleResult = async function handleResult(request) {
      const req = request || {};
      const job = await lookup(req.operationId);
      if (!job) return { success: false, error: 'Unknown operationId' };
      if (isTerminal(job.status)) {
        manager._earlyResults.delete(req.operationId);
        return { success: false, error: 'Job is not active' };
      }
      return manager._applyResult(job, req);
    };

    manager.handleProgress = async function handleProgress(request) {
      const req = request || {};
      const job = await lookup(req.operationId);
      if (!job) return { success: false, error: 'Unknown operationId' };
      const allowed = [STATUS.AwaitingReload, STATUS.AwaitingCalibration, STATUS.Validating];
      if (allowed.indexOf(req.status) !== -1 && !isTerminal(job.status)) {
        try { transition(job, req.status, 'progress: ' + req.status); await persist(job); }
        catch (_) { /* out-of-order progress is ignored */ }
      }
      return { success: true, job };
    };

    // ── Library ────────────────────────────────────────────────────────────────
    manager.libraryList = async function libraryList() {
      return { success: true, components: await storage().listComponents() };
    };

    manager.librarySave = async function librarySave(request) {
      const req = request || {};
      const job = await lookup(req.operationId);
      if (!job) return { success: false, error: 'Job not found' };
      if (!job.result) return { success: false, error: 'No result to save' };
      const result = job.result;
      const component = {
        componentId: result.componentId || keyFor('component'),
        operationId: job.operationId,
        name: String(req.name || job.componentName || 'Component').slice(0, 200),
        category: String(req.category || 'Uncategorized').slice(0, 100),
        sourceUrl: job.sourceUrl,
        createdAt: nowIso(),
        html: result.html || '',
        css: result.css || '',
        result
      };
      await storage().saveComponent(component);
      return { success: true, component };
    };

    manager.libraryDelete = async function libraryDelete(componentId) {
      if (!componentId) return { success: false, error: 'Missing componentId' };
      await storage().deleteComponent(componentId);
      return { success: true, componentId };
    };

    // ── Singleton workspace tab (race-safe across the whole profile) ──────────
    manager.openWorkspace = function openWorkspace() {
      if (manager._workspaceLock) return manager._workspaceLock;
      manager._workspaceLock = manager._openWorkspaceUnlocked().then(
        value => { manager._workspaceLock = null; return value; },
        err => { manager._workspaceLock = null; throw err; }
      );
      return manager._workspaceLock;
    };

    function workspaceUrl() {
      if (chromeApi && chromeApi.runtime && typeof chromeApi.runtime.getURL === 'function') {
        return chromeApi.runtime.getURL('workspace/index.html');
      }
      return 'chrome-extension://suid/workspace/index.html';
    }

    async function queryWorkspaceTabs(url) {
      if (chromeApi && chromeApi.tabs && chromeApi.tabs.query) {
        try {
          const tabs = await callWithCallback(chromeApi.tabs.query.bind(chromeApi.tabs),
            [{ url: [url, url + '*'] }], value => value || [], []);
          if (Array.isArray(tabs) && tabs.length) return tabs;
        } catch (_) {}
        try {
          const tabs = await callWithCallback(chromeApi.tabs.query.bind(chromeApi.tabs),
            [{}], value => value || [], []);
          return (Array.isArray(tabs) ? tabs : []).filter(tab => isWorkspaceUrl(tab.url));
        } catch (_) {}
      }
      return [];
    }

    manager._openWorkspaceUnlocked = async function openWorkspaceUnlocked() {
      const url = workspaceUrl();
      // Re-detect stale tabIds every time: a cached id may point to a closed tab.
      for (const candidate of await queryWorkspaceTabs(url)) {
        const live = await getTab(chromeApi, candidate.id);
        if (live && isWorkspaceUrl(live.url || live.pendingUrl || '')) {
          if (chromeApi && chromeApi.tabs && chromeApi.tabs.update) {
            await callWithCallback(chromeApi.tabs.update.bind(chromeApi.tabs),
              [live.id, { active: true }], value => value || live, live);
          }
          return { success: true, tabId: live.id };
        }
      }
      const created = await callWithCallback(chromeApi.tabs.create.bind(chromeApi.tabs),
        [{ url, active: true }], value => value, null);
      if (!created || created.__chromeError || created.id == null) {
        return { success: false, error: 'Could not open workspace tab' };
      }
      return { success: true, tabId: created.id };
    };

    // ── Selection mode ─────────────────────────────────────────────────────────
    manager.selectComponent = async function selectComponent(request, sender) {
      const req = request || {};
      let tabId = req.tabId;
      if (tabId == null && sender && sender.tab && sender.tab.id != null) tabId = sender.tab.id;
      if (tabId == null && chromeApi && chromeApi.tabs && chromeApi.tabs.query) {
        const tabs = await callWithCallback(chromeApi.tabs.query.bind(chromeApi.tabs),
          [{ active: true, currentWindow: true }], value => value || [], []);
        tabId = tabs.length ? tabs[0].id : null;
      }
      if (tabId == null) return { success: false, error: 'No active tab' };

      if (chromeApi && chromeApi.scripting) {
        try {
          if (chromeApi.scripting.insertCSS) {
            await chromeApi.scripting.insertCSS({
              target: { tabId, allFrames: true }, files: ['content/inspector.css']
            });
          }
          if (chromeApi.scripting.executeScript) {
            await chromeApi.scripting.executeScript({
              target: { tabId, allFrames: true }, files: INJECT_FILES
            });
          }
        } catch (_) {
          // Injection may already have happened; activation still proceeds.
        }
      }
      const response = await sendMessageToTab(chromeApi, tabId, {
        action: 'toggleInspector', isActive: true, queueMode: true, tabId
      });
      // A tab with no injected content script (e.g. the popup page itself, or a
      // discarded/privileged page) answers with an error or never answers —
      // that must NOT be reported as success, or the popup closes and the user
      // has no idea the selection never started.
      if (response && response.__chromeError) {
        return { success: false, error: response.__chromeError };
      }
      if (!response || response.success === false) {
        return { success: false, error: (response && response.error) || 'Could not activate inspector on this page' };
      }
      return { success: true, tabId };
    };

    // ── Local data commands ────────────────────────────────────────────────────
    manager.clearHistory = async function clearHistory() {
      manager._queue = [];
      manager._jobs.clear();
      return storage().clearHistory();
    };
    manager.deleteAllData = async function deleteAllData() {
      manager._queue = [];
      manager._jobs.clear();
      manager._earlyResults.clear();
      return storage().deleteAllData();
    };

    // ── Message contract ───────────────────────────────────────────────────────
    const handlers = {
      suidJobsList: () => manager.list(),
      suidJobGet: req => manager.get(req.operationId),
      suidJobEnqueue: (req, sender) => manager.enqueue(req, sender),
      suidJobCancel: req => manager.cancel(req.operationId),
      suidJobRetry: req => manager.retry(req.operationId),
      suidJobDelete: req => manager.delete(req.operationId),
      suidLibraryList: () => manager.libraryList(),
      suidLibrarySave: req => manager.librarySave(req),
      suidLibraryDelete: req => manager.libraryDelete(req.componentId),
      suidOpenWorkspace: () => manager.openWorkspace(),
      suidClearHistory: () => manager.clearHistory(),
      suidDeleteAllData: () => manager.deleteAllData(),
      suidSelectComponent: (req, sender) => manager.selectComponent(req, sender),
      suidJobResult: req => manager.handleResult(req),
      suidJobProgress: req => manager.handleProgress(req)
    };

    manager.dispatch = function dispatch(request, sender) {
      const action = request && request.action;
      const handler = handlers[action];
      if (!handler) return null;
      return Promise.resolve().then(() => handler(request, sender));
    };

    manager.handleMessage = function handleMessage(request, sender, sendResponse) {
      const action = request && request.action;
      if (!handlers[action]) return false;
      manager.dispatch(request, sender).then(
        response => sendResponse(response),
        err => sendResponse({ success: false, error: String(err && err.message || err) })
      );
      return true;
    };

    manager.snapshot = function snapshot() {
      return Array.from(manager._jobs.values()).map(job => ({
        operationId: job.operationId, status: job.status
      }));
    };

    return manager;
  }

  const api = {
    STATUS, TRANSITIONS, TERMINAL: Array.from(TERMINAL),
    transition, mapResultStatus, create
  };
  root.SuidJobs = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
