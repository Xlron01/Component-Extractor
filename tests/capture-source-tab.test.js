const test = require('node:test');
const assert = require('node:assert/strict');
const SUIDPlatform = require('../platform/adapter.js');

// BUGFIX-FIREFOX-CAPTURE-01 — the captured frame must come from the tab that
// owns the component, never from whichever tab happens to be active.

const SRC_PNG = 'data:image/png;base64,U1JD';   // the SOURCE tab marker
const WS_PNG = 'data:image/png;base64,V0s=';    // the WORKSPACE marker

function makeApi(opts) {
  const o = opts || {};
  const calls = { captureTab: [], captureVisibleTab: [] };
  const api = {
    runtime: { lastError: null, getURL: p => 'moz-extension://x/' + p },
    tabs: Object.assign({
      _tabs: new Map([[7, { id: 7, windowId: 3, active: false }], [9, { id: 9, windowId: 3, active: true }]]),
      get(id, cb) {
        const t = this._tabs.get(id) || null;
        if (cb) cb(t);
        return Promise.resolve(t);
      },
      query(info, cb) {
        const all = Array.from(this._tabs.values());
        const out = all.filter(t => (!info.windowId || t.windowId === info.windowId) &&
          (info.active === undefined || !!t.active === !!info.active));
        if (cb) cb(out);
        return Promise.resolve(out);
      },
      captureVisibleTab(windowId, opts, cb) {
        calls.captureVisibleTab.push({ windowId, opts });
        const r = WS_PNG;
        if (cb) cb(r);
        return Promise.resolve(r);
      },
    }, o.tabs || {}),
    storage: { local: { get(k, cb) { cb && cb({}); return Promise.resolve({}); }, set(i, cb) { cb && cb(); return Promise.resolve(); } } }
  };
  if (o.captureTab !== false) {
    // Firefox's tabs.captureTab is PROMISE-ONLY: a callback argument is rejected
    // with "Incorrect argument types" — the adapter must not append one.
    api.tabs.captureTab = function (tabId, options, cb) {
      if (cb) { throw new Error('Incorrect argument types for tabs.captureTab.'); }
      calls.captureTab.push({ tabId, options });
      return Promise.resolve(SRC_PNG);
    };
  }
  return { api, calls };
}

// Chrome-like: no tabs.captureTab exists.
function chromeLike() { return makeApi({ captureTab: false }); }
// Firefox-like: tabs.captureTab exists.
function firefoxLike(overrides) {
  const base = makeApi({ captureTab: true });
  if (overrides && overrides.tabs) Object.assign(base.api.tabs, overrides.tabs);
  return base;
}

const FIREFOX_HINT = function (api) {
  api.runtime.getBrowserInfo = (cb) => { cb && cb({ name: 'Firefox', version: '161.0' }); return Promise.resolve({ name: 'Firefox' }); };
  return api;
};

test('firefox: captureSourceTab targets the exact tab with captureTab', async () => {
  const { api, calls } = firefoxLike();
  FIREFOX_HINT(api);
  const platform = SUIDPlatform.createApi(api);
  assert.equal(platform.capabilities.explicitTabCapture, true);
  const out = await platform.captureSourceTab(7, { format: 'png' });
  assert.equal(out.targetTabId, 7);
  assert.equal(out.method, 'firefox.tabs.captureTab');
  assert.equal(out.dataUrl, SRC_PNG);
  assert.deepEqual(calls.captureTab, [{ tabId: 7, options: { format: 'png' } }]);
  assert.equal(calls.captureVisibleTab.length, 0, 'must never fall back to the active tab');
});

test('firefox: captureTab failure propagates (never silently captures the active tab)', async () => {
  const { api, calls } = firefoxLike({
    tabs: {
      captureTab(tabId, opts, cb) {
        calls.captureTab.push({ tabId });
        api.runtime.lastError = { message: 'tab is discarded' };
        if (cb) cb(undefined);
        api.runtime.lastError = null;
        return Promise.reject(new Error('tab is discarded'));
      }
    }
  });
  FIREFOX_HINT(api);
  const platform = SUIDPlatform.createApi(api);
  await assert.rejects(() => platform.captureSourceTab(7, { format: 'png' }), /discarded/);
  assert.equal(calls.captureVisibleTab.length, 0);
});

test('firefox: invalid source tab id fails closed', async () => {
  const { api } = firefoxLike();
  FIREFOX_HINT(api);
  const platform = SUIDPlatform.createApi(api);
  await assert.rejects(() => platform.captureSourceTab(null, {}), /invalid source tab id/);
  await assert.rejects(() => platform.captureSourceTab('7', {}), /invalid source tab id/);
});

test('chrome: source tab active → captures and reports the method', async () => {
  const { api, calls } = chromeLike(); // tab 9 is the active one in window 3
  const platform = SUIDPlatform.createApi(api);
  assert.equal(platform.capabilities.explicitTabCapture, false);
  const out = await platform.captureSourceTab(9, { format: 'png' });
  assert.equal(out.targetTabId, 9);
  assert.equal(out.method, 'chrome.tabs.captureVisibleTab');
  assert.equal(out.dataUrl, WS_PNG);
  assert.equal(calls.captureVisibleTab.length, 1);
});

test('chrome: source tab NOT active → fails closed, captures nothing', async () => {
  const { api, calls } = chromeLike(); // tab 7 exists but is not active
  const platform = SUIDPlatform.createApi(api);
  await assert.rejects(() => platform.captureSourceTab(7, { format: 'png' }),
    /is not the active tab .* refusing to capture another tab/);
  assert.equal(calls.captureVisibleTab.length, 0, 'no pixels from any other tab');
  assert.equal(calls.captureTab.length, 0);
});

test('chrome: source tab missing → fails closed', async () => {
  const { api, calls } = chromeLike();
  const platform = SUIDPlatform.createApi(api);
  await assert.rejects(() => platform.captureSourceTab(42, { format: 'png' }), /no longer exists/);
  assert.equal(calls.captureVisibleTab.length, 0);
});