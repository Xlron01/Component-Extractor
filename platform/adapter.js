// Component Extractor — cross-browser platform adapter (FIREFOX-PORT-01, Phase B).
//
// One module decides every Chrome/Firefox difference. Engine files, the job
// manager, storage and the workspace UI never branch on browser identity:
// they talk to this adapter (Chrome branch forwards to the same chrome object
// the product always used, preserving accepted Chrome behavior exactly).
//
// Divergences handled here:
//   1. chrome.debugger (CDP observability) does not exist in Firefox →
//      capabilities.debugger === false, observability must report Unsupported.
//   2. chrome.scripting.registerContentScripts/unregisterContentScripts
//      (dynamic WebGL recorder arming) do not exist in Firefox →
//      the Firefox manifest ships the recorder as a static content script and
//      arming degrades to the persisted pointerCalibrationPending flag + reload.
//   3. Manifest V3 background: Chrome = service worker, Firefox = event page
//      scripts. The adapter exposes only lifecycle-safe operations.
//
// Loadable with importScripts() or require(). Attaches SUIDPlatform to the
// global (window in pages, self in the worker).
(function (root) {
  'use strict';
  if (root.SUIDPlatform) return;
  if (typeof module !== 'undefined' && module.exports) { /* node tests use require */ }

  // ── callback ⇄ promise normalization (Firefox and Chrome both accept
  //    callbacks, but promise availability differs by API and version) ────────
  // owner (optional) is the API's parent object so lastError can be read even
  // when the method was bound away from it.
  function callWith(api, args, extractor, fallback, owner) {
    return new Promise(function (resolve) {
      if (!api) { resolve(fallback); return; }
      let settled = false;
      const done = function (value) { if (!settled) { settled = true; resolve(value); } };
      const wrapped = args.concat([function (response) {
        const last = owner && owner.runtime && owner.runtime.lastError;
        done(last ? { __platErr: last.message || 'platform error' } : extractor(response));
      }]);
      try {
        const maybe = api.apply(null, wrapped);
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(function (value) { done(extractor(value)); })
            .catch(function (err) { done({ __platErr: err && err.message }); });
        }
      } catch (err) { done({ __platErr: err && err.message }); }
    });
  }

  const identity = function (v) { return v; };

  function detectBrowserName(chromeLike) {
    // Synchronous hint only; getBrowserInfo() (async) confirms and is used for
    // display. Firefox implements runtime.getBrowserInfo; Chrome does not.
    if (chromeLike && chromeLike.runtime && typeof chromeLike.runtime.getBrowserInfo === 'function') {
      return 'firefox';
    }
    return 'chrome';
  }

  function getBrowserInfo(chromeLike) {
    return new Promise(function (resolve) {
      try {
        const fn = chromeLike && chromeLike.runtime && chromeLike.runtime.getBrowserInfo;
        if (typeof fn !== 'function') { resolve(null); return; }
        const maybe = fn.call(chromeLike.runtime);
        if (maybe && typeof maybe.then === 'function') {
          maybe.then(function (info) { resolve(info || null); })
            .catch(function () { resolve(null); });
          return;
        }
        fn.call(chromeLike.runtime, function (info) { resolve(info || null); });
      } catch (err) { resolve(null); }
    });
  }

  function isErr(value) { return !!value && typeof value === 'object' && value.__platErr; }

  // ── adapter factory ────────────────────────────────────────────────────────
  // createApi(chromeLike) — chromeLike is the global `chrome` (or an injected
  // stand-in in tests). Options let tests force a browser without a real one.
  function createApi(chromeLike, options) {
    const opts = options || {};
    const name = opts.name || detectBrowserName(chromeLike);
    const isFirefox = name === 'firefox';
    const api = {};

    api.browserName = name;
    api.isFirefox = isFirefox;
    api.isChrome = !isFirefox;
    api.capabilities = {
      // Debugger/CDP observability: real on Chrome, absent on Firefox.
      debugger: !!(chromeLike && chromeLike.debugger && chromeLike.debugger.attach),
      // Dynamic content-script registration used to arm the WebGL recorder.
      dynamicContentScripts: !!(chromeLike && chromeLike.scripting &&
        chromeLike.scripting.registerContentScripts),
      // Firefox MV3 runs background scripts as an event page; the job manager
      // already treats IndexedDB as the source of truth, so lifecycle exposure
      // is identical from the caller's perspective.
      eventPageBackground: isFirefox
    };
    api.observabilityAvailable = api.capabilities.debugger;
    api.getBrowserInfo = function () { return getBrowserInfo(chromeLike); };

    // ── runtime ───────────────────────────────────────────────────────────────
    const runtime = chromeLike && chromeLike.runtime;
    // Real extension APIs sometimes read `this` internally and Firefox promises
    // differ from Chrome's per method; bind every passthrough to its owner.
    const boundRuntime = runtime ? {
      getURL: runtime.getURL && runtime.getURL.bind(runtime),
      getManifest: runtime.getManifest && runtime.getManifest.bind(runtime),
      sendMessage: runtime.sendMessage && runtime.sendMessage.bind(runtime)
    } : {};
    api.runtime = {
      getURL: function (path) { return boundRuntime.getURL(path); },
      getManifest: function () { try { return boundRuntime.getManifest(); } catch (err) { return null; } },
      sendMessage: function (message) {
        return callWith(boundRuntime.sendMessage, [message], identity, { __platErr: 'no runtime' }, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      }
    };

    // ── storage ───────────────────────────────────────────────────────────────
    const local = chromeLike && chromeLike.storage && chromeLike.storage.local;
    const boundLocal = local ? {
      get: local.get && local.get.bind(local),
      set: local.set && local.set.bind(local),
      remove: local.remove && local.remove.bind(local)
    } : {};
    api.storage = {
      local: {
        get: function (keys) {
          return callWith(boundLocal.get, [keys], function (r) { return r || {}; }, {}, chromeLike)
            .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
        },
        set: function (items) {
          return callWith(boundLocal.set, [items], identity, undefined, chromeLike)
            .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
        },
        remove: function (keys) {
          return callWith(boundLocal.remove, [keys], identity, undefined, chromeLike)
            .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
        }
      }
    };

    // ── tabs ─────────────────────────────────────────────────────────────────
    const tabs = chromeLike && chromeLike.tabs;
    const boundTabs = tabs ? {
      query: tabs.query && tabs.query.bind(tabs),
      get: tabs.get && tabs.get.bind(tabs),
      create: tabs.create && tabs.create.bind(tabs),
      update: tabs.update && tabs.update.bind(tabs),
      reload: tabs.reload && tabs.reload.bind(tabs),
      sendMessage: tabs.sendMessage && tabs.sendMessage.bind(tabs),
      captureVisibleTab: tabs.captureVisibleTab && tabs.captureVisibleTab.bind(tabs)
    } : {};
    api.tabs = {
      query: function (info) {
        return callWith(boundTabs.query, [info], function (r) { return r || []; }, [], chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      get: function (tabId) {
        return callWith(boundTabs.get, [tabId], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      create: function (props) {
        return callWith(boundTabs.create, [props], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      update: function (tabId, props) {
        return callWith(boundTabs.update, [tabId, props], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      reload: function (tabId) {
        return callWith(boundTabs.reload, [tabId], identity, undefined, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      sendMessage: function (tabId, message) {
        return callWith(boundTabs.sendMessage, [tabId, message], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      captureVisibleTab: function (windowId, options_) {
        return callWith(boundTabs.captureVisibleTab, [windowId, options_], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      }
    };

    // ── scripting ─────────────────────────────────────────────────────────────
    const scripting = chromeLike && chromeLike.scripting;
    const boundScripting = scripting ? {
      executeScript: scripting.executeScript && scripting.executeScript.bind(scripting),
      insertCSS: scripting.insertCSS && scripting.insertCSS.bind(scripting),
      registerContentScripts: scripting.registerContentScripts && scripting.registerContentScripts.bind(scripting),
      unregisterContentScripts: scripting.unregisterContentScripts && scripting.unregisterContentScripts.bind(scripting)
    } : {};
    api.scripting = {
      executeScript: function (details) {
        return callWith(boundScripting.executeScript, [details], identity, null, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      },
      insertCSS: function (details) {
        return callWith(boundScripting.insertCSS, [details], identity, undefined, chromeLike)
          .then(function (r) { if (isErr(r)) throw new Error(r.__platErr); return r; });
      }
    };

    // ── permissions ──────────────────────────────────────────────────────────
    const permissions = chromeLike && chromeLike.permissions;
    const boundPermissions = permissions ? {
      contains: permissions.contains && permissions.contains.bind(permissions)
    } : {};
    api.permissions = {
      contains: function (perms) {
        return callWith(boundPermissions.contains, [perms], function (r) { return !!r; }, false, chromeLike)
          .then(function (r) { if (isErr(r)) return false; return r; });
      }
    };

    // ── Source-tab screenshot capture (BUGFIX-FIREFOX-CAPTURE-01) ─────────────
    // The captured frame of a Canvas/WebGL component must come from the tab that
    // owns the component. `tabs.captureVisibleTab(windowId)` captures whichever
    // tab is ACTIVE — and the Workspace tab auto-opens right after an enqueue,
    // so the component's "captured frame" would become a screenshot of the
    // extension's own UI.
    //
    // Firefox: tabs.captureTab(tabId) captures the exact tab (verified on the
    //         tested Firefox; feature-detected, never assumed from the namespace).
    // Chrome: no captureTab — verify the active tab of the source window IS the
    //         source tab before capturing; otherwise FAIL CLOSED. Never switch
    //         the user's tab and never capture a different tab's pixels.
    const captureTabFn = chromeLike && chromeLike.tabs && chromeLike.tabs.captureTab;
    api.capabilities.explicitTabCapture = !!(captureTabFn && isFirefox);
    api.captureSourceTab = function captureSourceTab(sourceTabId, options) {
      const opts = options || {};
      if (!Number.isInteger(sourceTabId)) {
        return Promise.reject(new Error('captureSourceTab: invalid source tab id'));
      }
      if (captureTabFn) {
        // Firefox (and any browser exposing captureTab): capture the exact tab.
        // NOTE: Firefox's captureTab is promise-only — appending a callback
        // argument is rejected with "Incorrect argument types", so it must be
        // invoked without one.
        return Promise.resolve()
          .then(function () { return captureTabFn.call(chromeLike.tabs, sourceTabId, opts); })
          .then(function (dataUrl) {
            if (!dataUrl) throw new Error('captureSourceTab: no image returned for tab ' + sourceTabId);
            return { dataUrl: dataUrl, method: (isFirefox ? 'firefox' : 'browser') + '.tabs.captureTab', targetTabId: sourceTabId };
          })
          .catch(function (err) {
            throw new Error((err && err.message) || String(err));
          });
      }
      // Chrome path: only capture when the source tab is the active tab of its
      // window; fail closed otherwise (no tab switching, no cross-tab pixels).
      return api.tabs.get(sourceTabId).then(function (sourceTab) {
        if (!sourceTab || !Number.isInteger(sourceTab.windowId)) {
          throw new Error('captureSourceTab: source tab ' + sourceTabId + ' no longer exists');
        }
        return api.tabs.query({ windowId: sourceTab.windowId, active: true }).then(function (active) {
          const activeTab = active && active[0];
          if (!activeTab || activeTab.id !== sourceTabId) {
            throw new Error('captureSourceTab: source tab ' + sourceTabId +
              ' is not the active tab (active: ' + (activeTab ? activeTab.id : 'none') +
              ') — refusing to capture another tab');
          }
          return callWith(boundTabs.captureVisibleTab, [sourceTab.windowId, opts], identity, null, chromeLike);
        });
      }).then(function (r) {
        if (isErr(r)) throw new Error(r.__platErr);
        if (!r) throw new Error('captureSourceTab: no image returned for tab ' + sourceTabId);
        return { dataUrl: r, method: 'chrome.tabs.captureVisibleTab', targetTabId: sourceTabId };
      });
    };

    // ── WebGL recorder arming (the one genuine behavioral difference) ─────────
    // Chrome: dynamic registration (unregister → register) then flag → reload.
    // Firefox: static manifest registration; only the flag changes, then reload.
    // Both paths set pointerCalibrationPending exactly as accepted 1.1.0 does.
    const SCRIPT_ID = 'suid-webgl-recorder';
    const registration = {
      id: SCRIPT_ID,
      matches: ['<all_urls>'],
      js: ['content/webgl-recorder.js'],
      runAt: 'document_start',
      world: 'MAIN',
      persistAcrossSessions: false
    };

    api.armWebGLRecorder = function (options_) {
      const o = options_ || {};
      const calibratePointer = !!o.calibratePointer;
      const tabId = o.tabId;
      // pointerCalibrationPending keeps its accepted meaning: "the next selection
      // should calibrate the pointer". The separate webglRecorderArmed key is the
      // registration flag the Firefox static-gate reads (inert on Chrome: nothing
      // reads it there, because Chrome registers the recorder dynamically).
      const chain = api.storage.local.set({ pointerCalibrationPending: calibratePointer })
        .then(function () { return api.storage.local.set({ webglRecorderArmed: true }); });
      if (isFirefox || !api.capabilities.dynamicContentScripts) {
        // Static registration already present in the Firefox manifest; the
        // recorder gate reads the flag on the next load. Reload still needed.
        return chain.then(function () { if (tabId) return api.tabs.reload(tabId); });
      }
      // Chrome accepted path (verbatim from 1.1.0 background.js).
      return boundScripting.unregisterContentScripts({ ids: [SCRIPT_ID] })
        .catch(function () {})
        .then(function () { return chain; })
        .then(function () {
          return boundScripting.registerContentScripts([registration]);
        })
        .then(function () { if (tabId) return api.tabs.reload(tabId); });
    };

    return api;
  }

  const api = { createApi: createApi, detectBrowserName: detectBrowserName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SUIDPlatform = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);