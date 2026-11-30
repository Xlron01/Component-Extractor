// Shared URL redaction + fetch hardening for the SUID background worker.
// Safe to load with importScripts() or require(): attaches to globalThis and
// exports the same object to CommonJS so unit tests can exercise it in Node.
(function (root) {
  'use strict';
  if (root.SuidSecurity) return;

  const MAX_REDIRECTS = 5;
  const SAFE_SCHEMES = new Set(['http:', 'https:']);
  const SENSITIVE_WORD = /(?:token|auth|key|session|secret|password|passwd|code|sig|jwt|bearer|api[_-]?key)/i;

  function parseUrl(raw) {
    try { return new URL(String(raw == null ? '' : raw)); }
    catch (_) { return null; }
  }

  // A path segment is token-like when it names a secret or looks like an opaque
  // high-entropy credential (long mixed-case/alphanumeric value).
  function isTokenLikeSegment(segment) {
    if (!segment) return false;
    if (SENSITIVE_WORD.test(segment)) return true;
    return segment.length >= 24 &&
      /^[A-Za-z0-9_-]+$/.test(segment) &&
      /[A-Z]/.test(segment) && /[a-z]/.test(segment) && /\d/.test(segment);
  }

  function redactPath(pathname) {
    return String(pathname || '').split('/').map(segment =>
      isTokenLikeSegment(segment) ? '[redacted]' : segment).join('/');
  }

  // UI-safe URL: scheme + host + redacted path, with query and fragment removed.
  function redactUrl(raw) {
    const url = parseUrl(raw);
    if (!url) return '[invalid-url]';
    return url.protocol + '//' + url.host + redactPath(url.pathname);
  }

  // Backwards-compatible shape used by the CDP evidence adapter: endpoint plus
  // the list of query parameter names (values are never returned).
  function sanitizeUrl(raw) {
    const url = parseUrl(raw);
    if (!url) {
      return { endpoint: String(raw == null ? '' : raw).slice(0, 160), queryKeys: [] };
    }
    const keys = Array.from(url.searchParams.keys()).map(k =>
      SENSITIVE_WORD.test(k) ? k + '=[redacted]' : k);
    return { endpoint: redactUrl(raw), queryKeys: keys };
  }

  // Redact every URL embedded in a free-form string (CDP errors, diagnostics).
  function redactText(value) {
    return String(value == null ? '' : value)
      .replace(/https?:\/\/[^\s"'<>)\]]+/gi, match => {
        const trailing = match.match(/[.,;:]+$/);
        const suffix = trailing ? trailing[0] : '';
        return redactUrl(match.slice(0, match.length - suffix.length)) + suffix;
      });
  }

  function assertHttpUrl(raw) {
    const url = parseUrl(raw);
    if (!url) throw new Error('Invalid URL');
    if (!SAFE_SCHEMES.has(url.protocol)) {
      throw new Error('Blocked scheme: ' + url.protocol.replace(':', ''));
    }
    if (url.username || url.password) throw new Error('URL credentials are not allowed');
    return url;
  }

  // fetch() with an explicit manual redirect chain so no 3xx can resolve to a
  // file:, data:, chrome-extension:, javascript: or other non-http(s) target.
  async function safeFetch(raw, options) {
    const opts = Object.assign({}, options || {});
    const fetchImpl = opts.fetch || (typeof fetch === 'function' ? fetch : null);
    delete opts.fetch;
    if (typeof fetchImpl !== 'function') throw new Error('fetch unavailable');

    let url = assertHttpUrl(raw).toString();
    for (let redirects = 0; ; redirects++) {
      const response = await fetchImpl(url, Object.assign({}, opts, { redirect: 'manual' }));
      const status = response && response.status;
      if (status >= 300 && status < 400) {
        const location = response.headers && typeof response.headers.get === 'function'
          ? response.headers.get('location') : null;
        if (!location) return response;
        if (redirects >= MAX_REDIRECTS) throw new Error('Too many redirects');
        let next;
        try { next = new URL(location, url); }
        catch (_) { throw new Error('Invalid redirect target'); }
        url = assertHttpUrl(next.toString()).toString();
        continue;
      }
      // Some environments report the final URL on the response itself.
      if (response && response.url) assertHttpUrl(response.url);
      return response;
    }
  }

  function validateUnicornProjectId(projectId) {
    const id = String(projectId == null ? '' : projectId);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid Unicorn project id');
    return id;
  }

  const UNICORN_HOSTS = [
    'https://assets.unicorn.studio/embeds/',
    'https://storage.googleapis.com/unicornstudio-production/embeds/'
  ];

  async function fetchUnicornScene(projectId, options) {
    const id = validateUnicornProjectId(projectId);
    let lastError = null;
    for (const base of UNICORN_HOSTS) {
      try {
        const response = await safeFetch(base + id, options);
        if (response && response.ok) return await response.json();
        lastError = new Error('HTTP ' + (response && response.status));
      } catch (err) { lastError = err; }
    }
    throw lastError || new Error('Failed to fetch scene data');
  }

  const api = {
    SCHEME_WHITELIST: ['http', 'https'],
    MAX_REDIRECTS,
    parseUrl, isTokenLikeSegment, redactPath, redactUrl, sanitizeUrl, redactText,
    assertHttpUrl, safeFetch, validateUnicornProjectId, fetchUnicornScene
  };

  root.SuidSecurity = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
