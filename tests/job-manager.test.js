const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../background/job-manager.js');

const clone = value => JSON.parse(JSON.stringify(value));

function makeStorage() {
  const jobs = new Map();
  const components = new Map();
  const results = new Map();
  const evidence = new Map();
  return {
    jobs, components, results, evidence,
    async init() { return {}; },
    async listJobs() { return Array.from(jobs.values()).map(clone); },
    async getJob(id) { return jobs.has(id) ? clone(jobs.get(id)) : null; },
    async saveJob(job) { jobs.set(job.operationId, clone(job)); return { success: true }; },
    async saveResult(id, result) { results.set(id, clone(result)); return { success: true }; },
    async deleteJob(id) { jobs.delete(id); results.delete(id); return { success: true }; },
    async listComponents() { return Array.from(components.values()).map(clone); },
    async saveComponent(component) { components.set(component.componentId, clone(component)); return { success: true }; },
    async deleteComponent(id) { components.delete(id); return { success: true }; },
    async appendEvidence(entry) {
      const key = entry.evidenceId || ('ev-' + evidence.size);
      evidence.set(key, clone(entry));
      return { success: true, evidenceId: key };
    },
    async clearHistory() { jobs.clear(); results.clear(); evidence.clear(); return { success: true }; },
    async deleteAllData() {
      jobs.clear(); results.clear(); evidence.clear(); components.clear();
      return { success: true };
    }
  };
}

function makeChrome(options) {
  const opts = options || {};
  const tabs = new Map(opts.tabs || []);
  const queryResults = opts.queryResults || null;
  let nextId = 100;
  const api = {
    dispatched: [],
    messages: [],
    injected: 0,
    tabsMap: tabs,
    runtime: {
      lastError: null,
      getURL: path => 'chrome-extension://suid/' + path,
      sendMessage(message, cb) { api.messages.push(message); if (cb) cb(); return Promise.resolve(); }
    },
    tabs: {
      async get(id) { return tabs.get(id) || null; },
      async query(info) {
        if (queryResults) return queryResults(info).map(clone);
        const all = Array.from(tabs.values());
        if (info && info.url) {
          const patterns = Array.isArray(info.url) ? info.url : [info.url];
          return all.filter(tab => patterns.some(pattern =>
            tab.url && tab.url.indexOf(String(pattern).replace(/\*$/, '')) === 0));
        }
        if (info && info.active) return all.filter(tab => tab.active);
        return all;
      },
      async create(info) {
        const tab = { id: nextId++, url: info.url, active: true };
        tabs.set(tab.id, tab);
        return tab;
      },
      async update(id) { return tabs.get(id) || null; },
      async sendMessage(tabId, message) {
        api.dispatched.push({ tabId, message });
        return opts.onTabMessage ? opts.onTabMessage(tabId, message) : { success: true };
      }
    },
    scripting: {
      async insertCSS() { api.injected++; },
      async executeScript() { api.injected++; }
    }
  };
  return api;
}

function makeManager(options) {
  const opts = options || {};
  const storage = opts.storage || makeStorage();
  const chrome = opts.chrome || makeChrome(opts.chromeOptions);
  const manager = J.create({
    storage, chrome,
    hooks: opts.hooks || {},
    resultTimeoutMs: opts.resultTimeoutMs || 2000
  });
  return { manager, storage, chrome };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function result(status, evidence) {
  return {
    status: status || 'Verified',
    componentId: 'c-1',
    html: '<div>hi</div>',
    strategy: { selected: { strategy: 'DomCss' } },
    failureReasons: [],
    evidence: Object.assign({ strategyToExecution: {
      executed: ['extractElementData'], applied: ['DomCss'], failed: []
    } }, evidence || {})
  };
}

test('message contract returns the exact top-level response keys', async () => {
  const { manager } = makeManager();
  const list = await manager.dispatch({ action: 'suidJobsList' });
  assert.deepEqual(Object.keys(list).sort(), ['jobs', 'success']);
  assert.equal(list.success, true);
  assert.ok(Array.isArray(list.jobs));

  const missing = await manager.dispatch({ action: 'suidJobGet', operationId: 'nope' });
  assert.equal(missing.success, false);
  assert.equal(await manager.dispatch({ action: 'unrelated' }, {}, () => {}), null);

  let response;
  const handled = manager.handleMessage({ action: 'suidJobsList' }, {}, value => { response = value; });
  assert.equal(handled, true);
  await flush();
  assert.equal(response.success, true);
  assert.equal(manager.handleMessage({ action: 'other' }, {}, () => {}), false);
});

test('enqueue stores all required job fields and sanitizes sourceUrl', async () => {
  const { manager, storage } = makeManager();
  const response = await manager.dispatch({
    action: 'suidJobEnqueue',
    sourceTabId: 7,
    sourceUrl: 'https://example.com/page?token=SECRET&page=1#frag',
    componentName: 'Card',
    componentIdentity: 'div.card',
    targetId: 'suid-1'
  }, { tab: { id: 7, url: 'https://example.com/page' }, frameId: 0 });
  assert.equal(response.success, true);
  const job = response.job;
  const fields = ['operationId', 'sourceTabId', 'sourceFrameId', 'sourceUrl', 'componentName',
    'componentIdentity', 'createdAt', 'updatedAt', 'status', 'selectedStrategy',
    'executedStrategy', 'appliedStrategy', 'result', 'evidence', 'diagnostics', 'error', 'retryInfo'];
  for (const field of fields) {
    assert.ok(Object.prototype.hasOwnProperty.call(job, field), 'missing field ' + field);
  }
  assert.equal(job.sourceUrl, 'https://example.com/page');
  assert.equal(job.sourceTabId, 7);
  assert.equal(job.componentIdentity, 'div.card');
  assert.ok(/^op-/.test(job.operationId));
  assert.ok((await storage.getJob(job.operationId)).operationId === job.operationId);

  const second = await manager.dispatch({ action: 'suidJobEnqueue', componentName: 'Two' });
  assert.notEqual(second.job.operationId, job.operationId);
  assert.equal(second.job.sourceUrl, '[invalid-url]');

  const fetched = await manager.dispatch({ action: 'suidJobGet', operationId: job.operationId });
  assert.equal(fetched.success, true);
  assert.equal(fetched.job.operationId, job.operationId);
});

test('state transitions are explicit and invalid transitions are rejected', () => {
  const job = { status: J.STATUS.Queued, diagnostics: [], updatedAt: '' };
  J.transition(job, J.STATUS.Processing, 'start');
  assert.equal(job.status, 'Processing');
  assert.throws(() => J.transition(job, J.STATUS.Queued), /Invalid transition: Processing -> Queued/);
  J.transition(job, J.STATUS.Validating);
  J.transition(job, J.STATUS.Partial);
  assert.equal(job.status, 'Partial');
  assert.throws(() => J.transition(job, J.STATUS.Processing), /Invalid transition: Partial -> Processing/);
  J.transition(job, J.STATUS.Queued);
  assert.equal(job.status, 'Queued');
  assert.equal(J.mapResultStatus('Failed'), J.STATUS.Failed);
  assert.equal(J.mapResultStatus('RequiresReload'), J.STATUS.AwaitingReload);
  assert.equal(J.mapResultStatus('Partial'), J.STATUS.Partial);
  assert.equal(J.mapResultStatus('Verified'), J.STATUS.Completed);
});

test('execution is serialized: only one extraction engine runs at a time', async () => {
  const { manager, chrome } = makeManager({
    chromeOptions: { tabs: [[7, { id: 7, url: 'https://example.com/page' }]] }
  });
  const enqueued = [];
  for (let i = 0; i < 3; i++) {
    const response = await manager.dispatch({
      action: 'suidJobEnqueue', sourceTabId: 7,
      sourceUrl: 'https://example.com/page', componentName: 'C' + i, targetId: 'suid-' + i
    });
    enqueued.push(response.job);
  }
  await flush();
  const runs = () => chrome.dispatched.filter(item => item.message.action === 'suidRunJob');
  assert.equal(runs().length, 1);
  assert.equal(runs()[0].message.operationId, enqueued[0].operationId);
  assert.equal(manager.snapshot().filter(item => item.status === 'Processing').length, 1);

  await manager.dispatch({ action: 'suidJobResult', operationId: enqueued[0].operationId,
    result: result('Verified') });
  await flush();
  assert.equal(runs().length, 2);
  await manager.dispatch({ action: 'suidJobResult', operationId: enqueued[1].operationId,
    result: result('Partial') });
  await flush();
  assert.equal(runs().length, 3);
  await manager.dispatch({ action: 'suidJobResult', operationId: enqueued[2].operationId,
    result: result('Verified') });
  await flush();

  const listed = await manager.list();
  assert.deepEqual(listed.jobs.map(job => job.status).sort(),
    ['Completed', 'Completed', 'Partial']);
  const completed = listed.jobs.find(job => job.operationId === enqueued[0].operationId);
  assert.equal(completed.selectedStrategy, 'DomCss');
  assert.deepEqual(completed.executedStrategy, ['extractElementData']);
  assert.deepEqual(completed.appliedStrategy, ['DomCss']);
});

test('retry increments retryInfo and keeps prior evidence', async () => {
  const { manager } = makeManager({
    chromeOptions: { tabs: [[7, { id: 7, url: 'https://example.com/p' }]] }
  });
  const first = (await manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/p', componentName: 'C' })).job;
  await flush();
  await manager.dispatch({ action: 'suidJobResult', operationId: first.operationId,
    result: result('Verified'), evidence: [{ evidenceId: 'ev-a', note: 'first pass' }] });
  await flush();
  const before = (await manager.get(first.operationId)).job;
  assert.equal(before.evidence.length, 1);

  const retried = await manager.dispatch({ action: 'suidJobRetry', operationId: first.operationId });
  assert.equal(retried.success, true);
  assert.equal(retried.job.retryInfo.attempts, 1);
  assert.equal(retried.job.evidence.length, 1);
  assert.equal(retried.job.error, null);
  assert.ok(retried.job.status === 'Queued' || retried.job.status === 'Processing');
});

test('cancel clears listeners/recorder and stops the job', async () => {
  let cancelled = null;
  const { manager, chrome } = makeManager({
    chromeOptions: { tabs: [[7, { id: 7, url: 'https://example.com/p' }]] },
    hooks: { onCancel: async job => { cancelled = job; } }
  });
  const job = (await manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/p', componentName: 'C' })).job;
  await flush();
  const response = await manager.dispatch({ action: 'suidJobCancel', operationId: job.operationId });
  assert.equal(response.success, true);
  assert.equal(response.job.status, 'Cancelled');
  assert.ok(cancelled);
  assert.equal(cancelled.operationId, job.operationId);

  await flush();
  const runs = chrome.dispatched.filter(item => item.message.action === 'suidRunJob');
  assert.equal(runs.length, 1, 'cancelled job must not start another engine');

  // Default cleanup notifies the tab and detaches the optional recorder.
  let detached = false;
  const second = makeManager({
    chromeOptions: { tabs: [[9, { id: 9, url: 'https://example.com/p' }]] },
    hooks: { detach: async () => { detached = true; } }
  });
  const job2 = (await second.manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 9, sourceUrl: 'https://example.com/p', componentName: 'C' })).job;
  await second.manager.cancel(job2.operationId);
  assert.equal(detached, true);
  assert.ok(second.chrome.dispatched.some(item => item.message.action === 'stopInspector'));
});

test('a failed job is isolated and the next queued job still runs', async () => {
  let callCount = 0;
  const { manager, chrome } = makeManager({
    chromeOptions: {
      tabs: [[7, { id: 7, url: 'https://example.com/page' }]],
      onTabMessage: (tabId, message) => {
        if (message.action === 'suidRunJob' && ++callCount === 1) {
          return { success: false, error: 'engine boom' };
        }
        return { success: true };
      }
    }
  });
  const first = (await manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/page', componentName: 'A' })).job;
  const second = (await manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/page', componentName: 'B' })).job;
  await flush();
  await flush();
  const failed = (await manager.get(first.operationId)).job;
  assert.equal(failed.status, 'Failed');
  assert.match(failed.error, /engine boom/);
  const runs = chrome.dispatched.filter(item => item.message.action === 'suidRunJob');
  assert.equal(runs.length, 2);
  await manager.dispatch({ action: 'suidJobResult', operationId: second.operationId,
    result: result('Verified') });
  await flush();
  assert.equal((await manager.get(second.operationId)).job.status, 'Completed');
});

test('closed or navigated source tabs fail the job clearly', async () => {
  const closed = makeManager({ chromeOptions: { tabs: [] } });
  const jobA = (await closed.manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 42, sourceUrl: 'https://example.com/a', componentName: 'A' })).job;
  await flush();
  const failedA = (await closed.manager.get(jobA.operationId)).job;
  assert.equal(failedA.status, 'Failed');
  assert.match(failedA.error, /Source tab closed/);

  const navigated = makeManager({
    chromeOptions: { tabs: [[7, { id: 7, url: 'https://example.com/elsewhere' }]] }
  });
  const jobB = (await navigated.manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/original', componentName: 'B' })).job;
  await flush();
  const failedB = (await navigated.manager.get(jobB.operationId)).job;
  assert.equal(failedB.status, 'Failed');
  assert.match(failedB.error, /Source tab navigated/);
});

test('workspace tab is a race-safe singleton with stale-id detection', async () => {
  const { manager, chrome } = makeManager();
  const [a, b] = await Promise.all([
    manager.dispatch({ action: 'suidOpenWorkspace' }),
    manager.dispatch({ action: 'suidOpenWorkspace' })
  ]);
  assert.equal(a.success, true);
  assert.equal(b.success, true);
  assert.equal(a.tabId, b.tabId);
  assert.equal(chrome.tabsMap.size, 1);

  const again = await manager.dispatch({ action: 'suidOpenWorkspace' });
  assert.equal(again.tabId, a.tabId);
  assert.equal(chrome.tabsMap.size, 1);

  // A cached/stale tab id must be re-detected: query reports it but get() does not.
  chrome.tabsMap.delete(a.tabId);
  const reopened = await manager.dispatch({ action: 'suidOpenWorkspace' });
  assert.equal(reopened.success, true);
  assert.notEqual(reopened.tabId, a.tabId);
  assert.equal(chrome.tabsMap.size, 1);
});

test('library save/list/delete round trip', async () => {
  const { manager } = makeManager({
    chromeOptions: { tabs: [[7, { id: 7, url: 'https://example.com/p' }]] }
  });
  const job = (await manager.dispatch({ action: 'suidJobEnqueue',
    sourceTabId: 7, sourceUrl: 'https://example.com/p', componentName: 'Card' })).job;
  await flush();
  await manager.dispatch({ action: 'suidJobResult', operationId: job.operationId,
    result: result('Verified') });
  await flush();
  const saved = await manager.dispatch({ action: 'suidLibrarySave',
    operationId: job.operationId, name: 'My Card', category: 'Buttons' });
  assert.equal(saved.success, true);
  assert.equal(saved.component.name, 'My Card');
  assert.equal(saved.component.category, 'Buttons');

  const listed = await manager.dispatch({ action: 'suidLibraryList' });
  assert.deepEqual(Object.keys(listed).sort(), ['components', 'success']);
  assert.equal(listed.components.length, 1);
  const removed = await manager.dispatch({ action: 'suidLibraryDelete',
    componentId: saved.component.componentId });
  assert.equal(removed.success, true);
  assert.equal((await manager.libraryList()).components.length, 0);
});

test('suidSelectComponent injects and activates queue-mode selection', async () => {
  const { manager, chrome } = makeManager();
  const response = await manager.dispatch({ action: 'suidSelectComponent',
    tabId: 7 }, { tab: { id: 7 } });
  assert.equal(response.success, true);
  assert.equal(response.tabId, 7);
  assert.ok(chrome.injected >= 2);
  const toggle = chrome.dispatched.find(item => item.message.action === 'toggleInspector');
  assert.equal(toggle.tabId, 7);
  assert.equal(toggle.message.queueMode, true);
  assert.equal(toggle.message.isActive, true);
});

test('clear history and delete all data are exposed as messages', async () => {
  const { manager, storage } = makeManager();
  await manager.dispatch({ action: 'suidJobEnqueue', componentName: 'A' });
  await manager.dispatch({ action: 'suidLibrarySave', operationId: 'missing' });
  const cleared = await manager.dispatch({ action: 'suidClearHistory' });
  assert.equal(cleared.success, true);
  assert.equal((await manager.list()).jobs.length, 0);
  const deleted = await manager.dispatch({ action: 'suidDeleteAllData' });
  assert.equal(deleted.success, true);
  assert.equal(storage.jobs.size, 0);
});
