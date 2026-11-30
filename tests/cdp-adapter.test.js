const test = require('node:test');
const assert = require('node:assert/strict');

function loadAdapter(opts) {
  const o = Object.assign({ grant: true, attachFails: false, targetFails: false }, opts);
  const listeners = {};
  global.chrome = {
    permissions: { contains: async () => o.grant },
    debugger: {
      onEvent: { addListener: fn => { listeners.event = fn; } },
      onDetach: { addListener: fn => { listeners.detach = fn; } },
      attach: async () => { if (o.attachFails) throw new Error('attach failed'); },
      detach: async () => {},
      sendCommand: async (target, cmd) => { if (cmd === 'Bogus.enable') throw new Error('unsupported domain'); },
      getTargets: async () => { if (o.targetFails) throw new Error('targets failed');
        return o.targets || [{ type: 'page', tabId: 7, url: 'https://example.com/page' },
                { type: 'worker', id: 'sw1', url: 'https://example.com/sw.js?token=abc' },
                { type: 'worker', id: 'other', url: 'chrome-extension://x/background.js' }]; }
    }
  };
  delete globalThis.SuidObs;
  delete require.cache[require.resolve('../background/observability.js')];
  require('../background/observability.js');
  return { api: globalThis.SuidObs, listeners };
}

test('adapter starts Disabled and requests no permission implicitly', () => {
  const { api } = loadAdapter();
  assert.equal(api.status().status, 'Disabled');
});

test('adapter reports Permission Required when debugger is not granted', async () => {
  const { api } = loadAdapter({ grant: false });
  const r = await api.activate(7);
  assert.equal(r.status, 'Permission Required');
  assert.equal(api.status().attached, false);
});

test('attach failure is isolated and does not throw into extraction', async () => {
  const { api } = loadAdapter({ attachFails: true });
  const r = await api.activate(7);
  assert.equal(r.status, 'Failed');
  assert.match(r.error, /attach failed/);
});

test('events are sanitized: URLs redacted, WebSocket payload contents not stored', async () => {
  const { api, listeners } = loadAdapter();
  await api.activate(7);
  listeners.event({ tabId: 7 }, 'Network.requestWillBeSent', {
    requestId: 'r1', frameId: 'f1', initiator: { type: 'script' },
    request: { url: 'https://example.com/api?token=SECRET&page=1', method: 'GET' } });
  listeners.event({ tabId: 8 }, 'Network.requestWillBeSent', {
    request: { url: 'https://other.test/ignored' } });
  listeners.event({ tabId: 7 }, 'Network.webSocketFrameSent', {
    requestId: 'ws1', timestamp: 123, response: { payloadData: 'super-secret-message' } });
  const s = await api.take();
  const net = s.events.find(e => e.category === 'network');
  const ws = s.events.find(e => e.category === 'websocket');
  assert.equal(net.url.endpoint, 'https://example.com/api');
  assert.ok(net.url.queryKeys.includes('token=[redacted]'));
  assert.ok(!JSON.stringify(s).includes('SECRET'));
  assert.ok(!JSON.stringify(s).includes('super-secret-message'));
  assert.equal(ws.direction, 'sent');
  assert.ok(ws.payloadBytes > 0);
  assert.equal(s.status, 'Completed');
});

test('service worker metadata is discovered without URL secrets and adapter detaches', async () => {
  const { api } = loadAdapter();
  await api.activate(7);
  const s = await api.take();
  assert.equal(s.serviceWorkers.length, 1);
  assert.match(s.serviceWorkers[0].url.endpoint, /sw\.js$/);
  assert.ok(!JSON.stringify(s).includes('abc'));
  assert.equal(api.status().attached, false);
});

test('cross-tab workers are suppressed when no tab origin can be derived', async () => {
  const { api } = loadAdapter({ targets: [
    { type: 'worker', id: 'foreign', url: 'https://unrelated.test/sw.js' }
  ] });
  await api.activate(7);
  const s = await api.take();
  assert.equal((s.serviceWorkers || []).length, 0);
});

test('explicit tabUrl binds service-worker reporting to that tab origin', async () => {
  const { api } = loadAdapter({ targets: [
    { type: 'worker', id: 'own', url: 'https://example.com/sw.js' },
    { type: 'worker', id: 'foreign', url: 'https://unrelated.test/sw.js' }
  ] });
  await api.activate(7, 'https://example.com/page?token=SECRET');
  const s = await api.take();
  assert.equal(s.serviceWorkers.length, 1);
  assert.match(s.serviceWorkers[0].url.endpoint, /example\.com\/sw\.js$/);
});

test('event buffer is bounded and counts survive truncation', async () => {
  const { api, listeners } = loadAdapter();
  await api.activate(7);
  for (let i = 0; i < api.MAX_EVENTS + 25; i++) {
    listeners.event({ tabId: 7 }, 'Network.requestWillBeSent', { requestId: 'r'+i, request: { url: 'https://x.test/' } });
  }
  const s = await api.take();
  assert.equal(s.events.length, api.MAX_EVENTS);
  assert.equal(s.counts.truncated, 25);
});

test('extraction result schema keeps html/css/mode and adds additive observability id', () => {
  const I = require('../content/intelligence-core.js');
  const r = I.createResult({ html: '<html></html>', css: '', mode: 'standalone',
    componentId: 'c1', operationId: 'op1' });
  assert.equal(r.html, '<html></html>');
  assert.equal(r.css, '');
  assert.equal(r.mode, 'standalone');
  assert.equal(r.operationId, 'op1');
  assert.equal(Object.prototype.hasOwnProperty.call(r, 'browserObservability'), false);
});
