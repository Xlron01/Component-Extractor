const test = require('node:test');
const assert = require('node:assert/strict');
const SUIDPlatform = require('../platform/adapter.js');

// ── fake chrome builders (callback + promise styles, like the real APIs) ──────
function baseChrome() {
  return {
    runtime: {
      lastError: null,
      getURL: path => 'chrome-extension://suid/' + path,
      sendMessage(message, cb) {
        if (cb) cb({ echo: message });
        return Promise.resolve({ echo: message });
      }
    },
    storage: {
      local: {
        __data: {},
        get(keys, cb) { cb && cb(this.__data); return Promise.resolve(this.__data); },
        set(items, cb) {
          Object.assign(this.__data, items);
          if (cb) cb();
          return Promise.resolve();
        },
        remove(keys, cb) {
          delete this.__data[keys];
          if (cb) cb();
          return Promise.resolve();
        }
      }
    },
    tabs: {
      query(info, cb) { const r = [{ id: 1, url: 'https://a.test/' }]; cb && cb(r); return Promise.resolve(r); },
      get(id, cb) { const r = { id }; cb && cb(r); return Promise.resolve(r); },
      create(p, cb) { const r = { id: 7, ...p }; cb && cb(r); return Promise.resolve(r); },
      update(id, p, cb) { const r = { id, ...p }; cb && cb(r); return Promise.resolve(r); },
      reload(id, cb) { cb && cb(); return Promise.resolve(); },
      sendMessage(id, m, cb) { const r = { ok: true, id }; cb && cb(r); return Promise.resolve(r); },
      captureVisibleTab(winId, opts, cb) { const r = 'data:image/png;base64,XX'; cb && cb(r); return Promise.resolve(r); }
    },
    scripting: {
      executeScript(d) { return Promise.resolve([{ result: true }]); },
      insertCSS(d) { return Promise.resolve(); },
      registerContentScripts(scripts) { (this.calls = this.calls || []).push(['register', scripts]); return Promise.resolve(); },
      unregisterContentScripts(o) { (this.calls = this.calls || []).push(['unregister', o]); return Promise.resolve(); }
    },
    permissions: {
      contains(p, cb) { const r = !!this.debuggerHint; cb && cb(r); return Promise.resolve(r); }
    },
    debuggerHint: true,
    debugger: {
      attach() { return Promise.resolve(); },
      detach() { return Promise.resolve(); },
      sendCommand() { return Promise.resolve({}); },
      getTargets(cb) { cb && cb([]); return Promise.resolve([]); },
      onEvent: { addListener() {} },
      onDetach: { addListener() {} }
    }
  };
}

test('chrome detection: capabilities enabled, arm path registers dynamic content script', async () => {
  const chromeLike = baseChrome();
  chromeLike.runtime.getBrowserInfo = undefined; // chrome-like
  const api = SUIDPlatform.createApi(chromeLike);
  assert.equal(api.browserName, 'chrome');
  assert.equal(api.isChrome, true);
  assert.equal(api.capabilities.debugger, true);
  assert.equal(api.capabilities.dynamicContentScripts, true);
  assert.equal(api.capabilities.eventPageBackground, false);
  assert.equal(api.observabilityAvailable, true);

  await api.armWebGLRecorder({ tabId: 3, calibratePointer: true });
  assert.equal(chromeLike.storage.local.__data.pointerCalibrationPending, true);
  assert.equal(chromeLike.storage.local.__data.webglRecorderArmed, true);
  const kinds = (chromeLike.scripting.calls || []).map(c => c[0]);
  assert.deepEqual(kinds, ['unregister', 'register']);
  const registration = chromeLike.scripting.calls.find(c => c[0] === 'register')[1][0];
  assert.equal(registration.js[0], 'content/webgl-recorder.js');
  assert.equal(registration.runAt, 'document_start');
  assert.equal(registration.world, 'MAIN');
  assert.equal(registration.persistAcrossSessions, false);
});

test('firefox detection: getBrowserInfo only, debugger/dynamic registration disabled', async () => {
  const chromeLike = baseChrome();
  chromeLike.runtime.getBrowserInfo = (cb) => { cb && cb({ name: 'Firefox', version: '161.0' }); return Promise.resolve({ name: 'Firefox', version: '161.0' }); };
  chromeLike.debugger = undefined; // Firefox: absent
  chromeLike.scripting.registerContentScripts = undefined;
  chromeLike.scripting.unregisterContentScripts = undefined;
  const api = SUIDPlatform.createApi(chromeLike);
  assert.equal(api.browserName, 'firefox');
  assert.equal(api.isFirefox, true);
  assert.equal(api.capabilities.debugger, false);
  assert.equal(api.capabilities.dynamicContentScripts, false);
  assert.equal(api.capabilities.eventPageBackground, true);
  assert.equal(api.observabilityAvailable, false);

  const info = await api.getBrowserInfo();
  assert.equal(info.name, 'Firefox');
  assert.equal(info.version, '161.0');
});

test('firefox arm path: flag + reload only, no registerContentScripts call', async () => {
  const chromeLike = baseChrome();
  chromeLike.runtime.getBrowserInfo = () => Promise.resolve({ name: 'Firefox' });
  chromeLike.debugger = undefined;
  chromeLike.scripting.registerContentScripts = undefined;
  chromeLike.scripting.unregisterContentScripts = undefined;
  const api = SUIDPlatform.createApi(chromeLike);

  await api.armWebGLRecorder({ tabId: 5, calibratePointer: false });
  assert.equal(chromeLike.storage.local.__data.pointerCalibrationPending, false);
  assert.equal(chromeLike.storage.local.__data.webglRecorderArmed, true);
  assert.equal(chromeLike.scripting.calls, undefined);
});

test('normalization: sendMessage, storage set/remove, captureVisibleTab reject errors', async () => {
  const chromeLike = baseChrome();
  chromeLike.debugger = undefined; // fakes: no debugger on either path here
  const api = SUIDPlatform.createApi(chromeLike);

  const sent = await api.runtime.sendMessage({ action: 'ping' });
  assert.equal(sent.echo.action, 'ping');
  await api.storage.local.set({ a: 1 });
  await api.storage.local.remove('a');

  const url = await api.tabs.captureVisibleTab(9, { format: 'png' });
  assert.equal(url, 'data:image/png;base64,XX');

  const tabs = await api.tabs.query({ url: 'https://a.test/' });
  assert.equal(tabs[0].id, 1);
  const created = await api.tabs.create({ url: 'x' });
  assert.equal(created.id, 7);

  // lastError must reject rather than resolve with junk.
  const errChrome = baseChrome();
  errChrome.runtime.lastError = { message: 'denied' };
  const errApi = SUIDPlatform.createApi(errChrome);
  await assert.rejects(() => errApi.runtime.sendMessage({ action: 'x' }), /denied/);
});

test('promise-style APIs without callbacks are also accepted (firefox-like)', async () => {
  const chromeLike = baseChrome();
  chromeLike.runtime.getBrowserInfo = () => Promise.resolve({ name: 'Firefox' });
  chromeLike.runtime.sendMessage = (message) => Promise.resolve({ echo: message }); // no cb support
  chromeLike.tabs.captureVisibleTab = (winId, opts) => Promise.resolve('data:png');
  chromeLike.permissions.contains = (p) => Promise.resolve(false);
  const api = SUIDPlatform.createApi(chromeLike);
  assert.equal((await api.runtime.sendMessage({ a: 1 })).echo.a, 1);
  assert.equal(await api.tabs.captureVisibleTab(1, {}), 'data:png');
  assert.equal(await api.permissions.contains({ permissions: ['debugger'] }), false);
});

test('adapter is require-able and idempotent per object', () => {
  const a = SUIDPlatform.createApi(baseChrome());
  const b = SUIDPlatform.createApi(baseChrome());
  assert.notEqual(a, b);
  assert.equal(a.browserName, 'chrome');
});