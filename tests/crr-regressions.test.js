// CRR regression protection (Workstream B).
// 1. A direct canvas click keeps the CANVAS as the extraction root.
// 2. A selection inside a frame enqueues with the TRUSTED TAB url (not the
//    frame url) — no false "Source tab navigated".
// 3. The frame url is recorded separately as evidence.
// 4. Extraction dispatch is routed to exactly the owning frame (exactly-once).
// 5. The generated WebGL replay activates float extensions and runs its setup
//    once (source invariants — the replay is generated code, not importable).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const J = require('../background/job-manager.js');

const ROOT = path.join(__dirname, '..');

// ─── fake DOM for content/inspector.js ────────────────────────────────────────
function loadInspector(captured) {
  const handlers = {};
  const canvas = {
    tagName: 'CANVAS', id: '', className: '',
    getBoundingClientRect: () => ({ left: 100, top: 100, width: 320, height: 180 }),
    ownerDocument: null
  };
  canvas.ownerDocument = { defaultView: { getComputedStyle: () => ({
    backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none' }) } };
  const body = {
    tagName: 'BODY', id: '', className: '',
    style: { removeProperty() {}, setProperty() {} },
    textContent: 'page text', children: [canvas], ownerDocument: null
  };
  body.ownerDocument = { defaultView: { getComputedStyle: () => ({
    backgroundColor: 'rgb(11, 16, 32)', backgroundImage: 'none' }) } };
  const doc = {
    body,
    documentElement: { tagName: 'HTML' },
    elementsFromPoint: () => [canvas, body],
    createElement: () => ({ style: {}, setAttribute() {} }),
    addEventListener: (type, fn) => { handlers[type] = fn; },
    removeEventListener: () => {}
  };
  const win = {
    self: null, top: null,
    document: doc,
    addEventListener: () => {}, removeEventListener: () => {}
  };
  win.self = win; win.top = win;
  const storage = { local: { set: (o, cb) => cb && cb(), get: (k, cb) => cb && cb({}) } };
  const messageListeners = [];
  const runtime = { lastError: null, sendMessage: (m, cb) => cb && cb({ success: true }),
    onMessage: { addListener(fn) { messageListeners.push(fn); } } };
  const chromeStub = { storage, runtime, tabs: { sendMessage: (m, cb) => cb && cb({ success: true }) } };
  const sandbox = { window: win, document: doc, chrome: chromeStub, console,
    setTimeout, clearTimeout, Node: { ELEMENT_NODE: 1 }, CustomEvent: class {}, PointerEvent: class {} };
  sandbox.globalThis = sandbox;
  const src = fs.readFileSync(path.join(ROOT, 'content/inspector.js'), 'utf8');
  const fn = new Function('window', 'document', 'chrome', 'globalThis', 'console',
    'setTimeout', 'clearTimeout', 'Node', 'CustomEvent', 'PointerEvent', src);
  fn(win, doc, chromeStub, sandbox, console, setTimeout, clearTimeout,
    sandbox.Node, sandbox.CustomEvent, sandbox.PointerEvent);
  return { win, doc, handlers, canvas, body, captured, messageListeners };
}

test('CRR-1: a direct canvas click keeps the CANVAS as the extraction root', async () => {
  const env = loadInspector();
  // runExtraction resolves via window.suidExtract — inject a capturing stub
  const extracted = [];
  env.win.suidExtract = (el) => { extracted.push(el); return Promise.resolve({ html: '<canvas>' }); };
  // the inspector registers its listeners only when the background activates it
  const listener = env.messageListeners[0];
  assert.ok(listener, 'runtime.onMessage listener registered');
  listener({ action: 'toggleInspector', isActive: true, queueMode: false, tabId: 7 },
    {}, () => {});
  const click = env.handlers.click;
  assert.ok(click, 'click handler registered after activation');
  click({
    clientX: 260, clientY: 190, target: env.canvas,
    stopPropagation() {}, preventDefault() {}
  });
  await new Promise(r => setTimeout(r, 50));
  assert.equal(extracted.length, 1, 'exactly one extraction');
  assert.equal(extracted[0].tagName, 'CANVAS', 'the CANVAS is the extraction root, not the body');
});

function handlersClick(env) {
  return env.handlers.click;
}

// ─── job-manager: frame identity ──────────────────────────────────────────────
function makeChromeWithFrames() {
  const tabs = new Map();
  tabs.set(7, { id: 7, url: 'http://host.test/page.html', active: true });
  const dispatched = [];
  const api = {
    dispatched,
    runtime: { lastError: null, getURL: p => 'chrome-extension://suid/' + p,
      sendMessage(m, cb) { if (cb) cb(); return Promise.resolve(); } },
    tabs: {
      async get(id) { return tabs.get(id) || null; },
      async query() { return Array.from(tabs.values()); },
      async create() { return { id: 1 }; },
      async update() { return null; },
      async sendMessage(tabId, message, options) {
        dispatched.push({ tabId, message, options });
        return { success: true };
      }
    },
    scripting: { async insertCSS() {}, async executeScript() {} }
  };
  return { api, tabs, dispatched };
}

const storageStub = () => {
  const jobs = new Map();
  return {
    async init() { return {}; },
    async listJobs() { return []; },
    async getJob(id) { return jobs.has(id) ? jobs.get(id) : null; },
    async saveJob(job) { jobs.set(job.operationId, job); return { success: true }; },
    async saveResult() { return { success: true }; },
    async deleteJob(id) { jobs.delete(id); return { success: true }; },
    async listComponents() { return []; },
    async saveComponent() { return { success: true }; },
    async deleteComponent() { return { success: true }; },
    async appendEvidence() { return { success: true, evidenceId: 'e1' }; },
    async clearHistory() { jobs.clear(); },
    async deleteAllData() { jobs.clear(); }
  };
};

async function enqueueFromFrame() {
  const { api, dispatched } = makeChromeWithFrames();
  const manager = J.create({ storage: storageStub(), chrome: api, hooks: {},
    resultTimeoutMs: 1500 });
  const sender = { tab: { id: 7, url: 'http://host.test/page.html' }, frameId: 5 };
  const res = await manager.enqueue({
    sourceTabId: 7,                    // trusted TAB identity
    frameUrl: 'http://host.test/inner-doc.html', // frame identity (evidence only)
    componentName: 'Inner Box', componentIdentity: 'inner-box', targetId: 't-1'
  }, sender);
  return { manager, job: res.job, dispatched, api };
}

test('CRR-2: a frame selection records the TRUSTED TAB url, not the frame url', async () => {
  const { job } = await enqueueFromFrame();
  assert.equal(job.sourceUrl, 'http://host.test/page.html',
    'the job url is the tab url (no false "Source tab navigated")');
  assert.notEqual(job.sourceUrl, 'http://host.test/inner-doc.html');
  assert.equal(job.sourceFrameId, 5, 'frame identity preserved separately');
  assert.equal(job.frameUrl, 'http://host.test/inner-doc.html',
    'frame url recorded as evidence only');
});

test('CRR-2b: the source validation passes for an unchanged tab after a frame selection', async () => {
  const { manager, job } = await enqueueFromFrame();
  await manager._validateSource(job); // must not throw "Source tab navigated"
});

test('CRR-2c: source validation still fails when the tab really navigated', async () => {
  const { api } = makeChromeWithFrames();
  api.tabsMap && null;
  const manager = J.create({ storage: storageStub(), chrome: api, hooks: {},
    resultTimeoutMs: 1500 });
  const sender = { tab: { id: 7, url: 'http://host.test/page.html' }, frameId: 0 };
  const { job } = await manager.enqueue({
    sourceUrl: 'http://host.test/page.html', componentName: 'c',
    componentIdentity: 'c', targetId: 't-2'
  }, sender);
  // simulate a real navigation of the tab
  api.tabs.get = async () => ({ id: 7, url: 'http://host.test/other.html' });
  await assert.rejects(() => manager._validateSource(job), /Source tab navigated/,
    'a genuine navigation must still fail closed');
});

test('CRR-3/4: extraction dispatch targets exactly the owning frame', async () => {
  const { job } = await enqueueFromFrame();
  assert.equal(job.sourceFrameId, 5);
  const { api, dispatched } = makeChromeWithFrames();
  const manager = J.create({ storage: storageStub(), chrome: api, hooks: {},
    resultTimeoutMs: 800 });
  const sender = { tab: { id: 7, url: 'http://host.test/page.html' }, frameId: 5 };
  await manager.enqueue({ sourceTabId: 7, frameUrl: 'http://host.test/inner-doc.html',
    componentName: 'c', componentIdentity: 'c', targetId: 't-3' }, sender);
  await new Promise(r => setTimeout(r, 300));
  const runs = dispatched.filter(d => d.message.action === 'suidRunJob');
  assert.equal(runs.length, 1, 'exactly one dispatch (exactly-once)');
  assert.equal(runs[0].options && runs[0].options.frameId, 5,
    'the dispatch carries the frame id so only the owning frame runs it');
  // top-level jobs keep the default (frame 0) routing
  const dispatched2 = [];
  const api2 = makeChromeWithFrames().api;
  api2.tabs.sendMessage = async (tabId, message, options) => {
    dispatched2.push({ tabId, message, options }); return { success: true };
  };
  const m2 = J.create({ storage: storageStub(), chrome: api2, hooks: {},
    resultTimeoutMs: 800 });
  await m2.enqueue({ sourceUrl: 'http://host.test/page.html', componentName: 'c',
    componentIdentity: 'c', targetId: 't-4' },
    { tab: { id: 7, url: 'http://host.test/page.html' }, frameId: 0 });
  await new Promise(r => setTimeout(r, 300));
  const runs2 = dispatched2.filter(d => d.message.action === 'suidRunJob');
  assert.equal(runs2.length, 1);
  assert.equal(runs2[0].options && runs2[0].options.frameId, 0,
    'top-level jobs are ALSO frame-targeted (frameId 0) — an embedded iframe\'s' +
    ' inspector must never race the real result');
});

// ─── WebGL replay invariants (generated code) ─────────────────────────────────
test('CRR-5: the generated replay activates float extensions and runs setup once', () => {
  const src = fs.readFileSync(path.join(ROOT, 'content/extractor.js'), 'utf8');
  assert.ok(src.includes("gl.getExtension('EXT_color_buffer_float')"),
    'replay context must request EXT_color_buffer_float (Firefox float renderability)');
  assert.ok(src.includes("gl.getExtension('EXT_color_buffer_half_float')"),
    'replay context must request EXT_color_buffer_half_float');
  assert.ok(src.includes("gl.getExtension('OES_texture_float_linear')"),
    'replay context must request OES_texture_float_linear');
  assert.ok(src.includes('const setup = frames.length > 1 ? frames.shift() : [];'),
    'the pre-render setup must be moved out of the frame cycle (runs once)');
  assert.ok(!/const setup = \[\];/.test(src),
    'the never-populated setup array must not come back');
  // the pointer model must reach the replay bundle
  assert.ok(src.includes('window.__suidPointerModel'),
    'the replay builder must consume the calibrated pointer model');
});