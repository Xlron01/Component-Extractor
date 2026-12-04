// Component Extractor — recorder arming gate (Firefox static-registration path).
//
// Runs in the ISOLATED world at document_start, before page scripts, and mirrors
// the state Chrome gets from dynamic content-script registration: the MAIN-world
// recorder (content/webgl-recorder.js) hooks WebGL at document_start in both
// browsers, but only emits its log node when the persisted arming flag
// (pointerCalibrationPending) says the user armed WebGL capture for this load.
//
// Communication with the MAIN world is DOM-based (attribute + CustomEvent),
// the same cross-world pattern the extension already uses for stop broadcasts.
(function () {
  'use strict';
  if (window.__suidRecorderGateReady) return;
  window.__suidRecorderGateReady = true;

  function setGate(value) {
    try {
      const el = document.documentElement || document.head || document.body;
      if (el && el.setAttribute) el.setAttribute('data-suid-recorder', value);
    } catch (_) { /* attribute is best-effort; event still fired */ }
    try {
      window.dispatchEvent(new CustomEvent(value === 'on'
        ? '__suid_recorder_arm__' : '__suid_recorder_disarm__'));
    } catch (_) { /* older CustomEvent constructor fallbacks not needed here */ }
  }

  function readFlag() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get({ webglRecorderArmed: false }, function (result) {
          const ok = !(chrome.runtime && chrome.runtime.lastError);
          resolve(ok ? !!(result && result.webglRecorderArmed) : false);
        });
      } catch (err) { resolve(false); }
    });
  }

  // Default disarmed until proven armed: never fabricate a recording.
  setGate('off');
  readFlag().then(function (armed) { setGate(armed ? 'on' : 'off'); });
})();