// Optional CDP evidence adapter. evidence-only; never influences extraction decisions.
(function (root) {
  if (root.SuidObs) return;
  const security = root.SuidSecurity ||
    (typeof require === 'function' ? require('./security.js') : null);
  const MAX_EVENTS = 300;
  const MAX_ERRORS = 12;
  const DOMAINS = ['Network.enable', 'Runtime.enable', 'Log.enable', 'Page.enable', 'Debugger.enable'];
  const state = {
    status: 'Disabled', tabId: null, tabUrl: null, attached: false, sessionId: 0,
    events: [], counts: {}, errors: [], enabledDomains: [], startedAt: null,
    lastFailure: null
  };

  function sanitizeUrl(raw) {
    if (security) return security.sanitizeUrl(raw);
    // Fallback for isolated loads: query and fragment are never retained and
    // token-like path segments are replaced.
    try {
      const u = new URL(String(raw || ''));
      const keys = Array.from(u.searchParams.keys()).map(k =>
        /token|auth|key|session|secret|password|code/i.test(k) ? k + '=[redacted]' : k);
      const path = u.pathname.split('/').map(segment =>
        /token|auth|key|session|secret|password|code/i.test(segment) ? '[redacted]' : segment).join('/');
      return { endpoint: u.origin + path, queryKeys: keys };
    } catch (_) {
      return { endpoint: String(raw || '').slice(0, 160).replace(/[?#].*$/, ''), queryKeys: [] };
    }
  }

  // Errors are metadata-only and bounded so a hostile page cannot exhaust the
  // service worker or leak credentials embedded in CDP error strings.
  function pushError(value) {
    if (state.errors.length >= MAX_ERRORS) {
      state.counts.errorTruncated = (state.counts.errorTruncated || 0) + 1;
      return;
    }
    const message = security ? security.redactText(value) : String(value == null ? '' : value);
    state.errors.push(message.slice(0, 200));
  }
  const sid = () => 'obs-' + (++state.sessionId).toString(36) + '-' + Date.now().toString(36);

  function add(category, eventType, details) {
    state.counts[category] = (state.counts[category] || 0) + 1;
    state.counts.total = (state.counts.total || 0) + 1;
    if (state.events.length >= MAX_EVENTS) {
      state.counts.truncated = (state.counts.truncated || 0) + 1;
      return;
    }
    state.events.push(Object.assign({
      evidenceId: sid(), category, eventType,
      timestamp: Date.now(), captureStatus: 'captured',
      sourceProtocolEvent: eventType,
      limitations: ['metadata-only', 'no-payload-content']
    }, details || {}));
  }

  function onEvent(source, method, params) {
    if (state.tabId === null || (source && source.tabId !== state.tabId)) return;
    const p = params || {};
    try {
      if (method === 'Network.requestWillBeSent') {
        add('network', method, { requestId: p.requestId, frameId: p.frameId,
          initiatorType: p.initiator && p.initiator.type, url: sanitizeUrl(p.request && p.request.url),
          method: p.request && p.request.method, timestamp: p.timestamp || Date.now() });
      } else if (method === 'Network.responseReceived') {
        add('network', method, { requestId: p.requestId,
          status: p.response && p.response.status, mimeType: p.response && p.response.mimeType,
          url: sanitizeUrl(p.response && p.response.url), timestamp: p.timestamp || Date.now() });
      } else if (method === 'Network.webSocketCreated') {
        add('websocket', method, { requestId: p.requestId, url: sanitizeUrl(p.url),
          initiatorType: p.initiator && p.initiator.type, timestamp: Date.now() });
      } else if (method === 'Network.webSocketFrameSent' || method === 'Network.webSocketFrameReceived') {
        const payload = p.response && p.response.payloadData;
        add('websocket', method, { requestId: p.requestId,
          direction: method === 'Network.webSocketFrameSent' ? 'sent' : 'received',
          payloadBytes: payload ? String(payload).length : 0, timestamp: p.timestamp || Date.now() });
      } else if (method === 'Runtime.consoleAPICalled') {
        add('console', method, { level: p.type, argumentCount: (p.args || []).length,
          timestamp: p.timestamp || Date.now(), limitations: ['text-not-persisted'] });
      } else if (method === 'Runtime.exceptionThrown') {
        add('exception', method, { timestamp: p.timestamp || Date.now(),
          limitations: ['description-not-persisted'] });
      } else if (method === 'Log.entryAdded') {
        const e = p.entry || {};
        add('console', method, { level: e.level, source: e.source, timestamp: e.timestamp || Date.now(),
          limitations: ['text-not-persisted'] });
      } else if (method === 'Page.frameNavigated') {
        add('frame', method, { frame: p.frame && p.frame.id, url: sanitizeUrl(p.frame && p.frame.url),
          timestamp: Date.now() });
      } else if (method === 'Debugger.scriptParsed') {
        add('script', method, { scriptId: p.scriptId, url: sanitizeUrl(p.url),
          length: (p.endLine || 0) - (p.startLine || 0), timestamp: Date.now(),
          limitations: ['source-not-persisted'] });
      }
    } catch (err) {
      pushError(err && err.message || err);
    }
  }

  function onDetach(source, reason) {
    if (source && source.tabId !== state.tabId) return;
    state.attached = false;
    state.lastFailure = reason;
    if (state.status === 'Capturing' || state.status === 'Attaching') state.status = 'Partial';
  }

  async function activate(tabId, tabUrl) {
    state.tabUrl = tabUrl || null;
    if (state.status === 'Attaching' || state.status === 'Capturing') {
      return { status: state.status, tabId: state.tabId, note: 'session already active' };
    }
    state.tabId = tabId;
    state.events = []; state.counts = {}; state.errors = []; state.enabledDomains = [];
    state.lastFailure = null; state.sessionId = 0;
    state.status = 'Attaching';
    try {
      const has = await chrome.permissions.contains({ permissions: ['debugger'] });
      if (!has) {
        state.status = 'Permission Required';
        return { status: state.status, tabId };
      }
      try { await chrome.debugger.attach({ tabId }, '1.3'); }
      catch (err) {
        const msg = String(err && err.message || err);
        if (/already attached/i.test(msg)) {
          state.attached = true; state.status = 'Capturing'; state.startedAt = Date.now();
          state.lastFailure = 'reused-existing-attachment';
          return { status: state.status, tabId, note: msg };
        }
        state.attached = false; state.status = 'Failed'; state.lastFailure = msg;
        return { status: state.status, tabId, error: msg };
      }
      state.attached = true;
      for (const cmd of DOMAINS) {
        try { await chrome.debugger.sendCommand({ tabId }, cmd); state.enabledDomains.push(cmd); }
        catch (err) { pushError(cmd + ':' + (err && err.message || err)); }
      }
      state.status = state.enabledDomains.length ? 'Capturing' : 'Failed';
      state.startedAt = Date.now();
      return { status: state.status, tabId, domains: state.enabledDomains.slice() };
    } catch (err) {
      state.status = 'Failed'; state.lastFailure = String(err && err.message || err);
      return { status: state.status, tabId, error: state.lastFailure };
    }
  }

  async function collectServiceWorkers() {
    try {
      const targets = await chrome.debugger.getTargets();
      // CDP reports service workers with type "worker" in chrome.debugger.getTargets.
      // Derive the tab origin from debugger targets themselves: the popup tab can
      // become active between the user's click and the permission request.
      const pageTarget = targets.find(t => t.type === 'page' && t.tabId === state.tabId);
      const originSource = (pageTarget && pageTarget.url) || state.tabUrl;
      let tabOrigin = null;
      try { tabOrigin = originSource ? new URL(originSource).origin : null; } catch (_) {}
      // Fail closed: without a trusted origin for this tab, never report workers
      // from unrelated tabs/origins.
      if (!tabOrigin) return [];
      return targets.filter(t => t.type === 'worker' && /\.js(\?|$)/.test(t.url) &&
        (() => { try { return new URL(t.url).origin === tabOrigin; } catch (_) { return false; } })())
        .map(t => ({
        targetId: t.id, url: sanitizeUrl(t.url), title: t.title || '',
        targetType: t.type, limitations: ['worker-target-type-ambiguous']
      }));
    } catch (err) {
      pushError('getTargets:' + (err && err.message || err));
      return [];
    }
  }

  async function take() {
    const summary = {
      status: state.status, tabId: state.tabId, sessionStartedAt: state.startedAt,
      categories: Object.keys(state.counts).filter(k => k !== 'total' && k !== 'truncated'),
      counts: Object.assign({}, state.counts),
      events: state.events.slice(), errors: state.errors.slice(0, 8),
      enabledDomains: state.enabledDomains.slice(),
      limitations: ['metadata-only', 'no-response-bodies', 'no-script-sources',
        'no-ws-payloads', 'no-auth-or-cookie-data', 'bounded-' + MAX_EVENTS + '-events']
    };
    if (!state.attached) {
      const finalStatus = state.status === 'Cancelled' ? 'Cancelled' : 'Disabled';
      state.events = []; state.counts = {};
      return Object.assign(summary, { status: finalStatus, reason: 'not-attached' });
    }
    try {
      const sw = await collectServiceWorkers();
      if (sw.length) {
        summary.serviceWorkers = sw;
        summary.counts.service_worker = sw.length;
        if (summary.categories.indexOf('service_worker') === -1) summary.categories.push('service_worker');
      }
    } catch (_) {}
    const wasCancelled = state.status === 'Cancelled';
    await detach(wasCancelled ? 'cancelled' : 'extraction-complete');
    summary.status = wasCancelled ? 'Cancelled' : (state.errors.length ? 'Partial' : 'Completed');
    state.events = []; state.counts = {}; state.status = 'Disabled';
    return summary;
  }

  async function detach(reason) {
    if (!state.attached || state.tabId === null) {
      if (state.status !== 'Cancelled') state.status = 'Disabled';
      return { detached: false };
    }
    try { await chrome.debugger.detach({ tabId: state.tabId }); }
    catch (err) { pushError('detach:' + (err && err.message || err)); }
    state.attached = false;
    state.status = reason === 'cancelled' ? 'Cancelled' : (state.errors.length ? 'Partial' : 'Completed');
    return { detached: true, reason };
  }

  function status() {
    return { status: state.status, tabId: state.tabId, attached: state.attached,
      counts: Object.assign({}, state.counts), lastFailure: state.lastFailure };
  }

  if (chrome && chrome.debugger) {
    chrome.debugger.onEvent.addListener(onEvent);
    chrome.debugger.onDetach.addListener(onDetach);
  }

  root.SuidObs = { activate, take, detach, status, MAX_EVENTS, MAX_ERRORS, DOMAINS: DOMAINS.slice() };
})(typeof globalThis !== 'undefined' ? globalThis : self);
