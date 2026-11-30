const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../background/storage.js');

function makeLocal(seed) {
  const data = Object.assign({}, seed || {});
  const calls = { gets: 0, sets: 0, removes: 0 };
  return {
    data, calls,
    get(keys, cb) {
      calls.gets++;
      const out = {};
      (Array.isArray(keys) ? keys : [keys]).forEach(key => {
        if (Object.prototype.hasOwnProperty.call(data, key)) out[key] = data[key];
      });
      if (cb) cb(out);
      return Promise.resolve(out);
    },
    set(values, cb) {
      calls.sets++;
      Object.assign(data, values);
      if (cb) cb();
      return Promise.resolve();
    },
    remove(keys, cb) {
      calls.removes++;
      (Array.isArray(keys) ? keys : [keys]).forEach(key => { delete data[key]; });
      if (cb) cb();
      return Promise.resolve();
    }
  };
}

function job(id, createdAt) {
  const at = createdAt || '2026-01-01T00:00:00.000Z';
  return {
    operationId: id, sourceTabId: 7, sourceFrameId: 0,
    sourceUrl: 'https://example.com/component', componentName: 'Card',
    componentIdentity: 'div.card', createdAt: at, updatedAt: at, status: 'Completed',
    selectedStrategy: 'DomCss', executedStrategy: [], appliedStrategy: [],
    result: { componentId: 'c-' + id, html: '<div></div>' }, evidence: [],
    diagnostics: [], error: null, retryInfo: { attempts: 0, history: [] }
  };
}

test('legacy 1.0.0 storage keys are migrated into IndexedDB without deleting originals', async () => {
  const local = makeLocal({
    extractedData: {
      operationId: 'legacy-op', componentId: 'legacy-c',
      source: { url: 'https://example.com/page?token=SECRET#f' },
      status: { component: 'Verified' }, html: '<b>old</b>'
    },
    extractionEvidence: [
      { operationId: 'legacy-op', evidenceId: 'ev-1', at: '2026-01-01T00:00:00.000Z' },
      { operationId: 'legacy-op', evidenceId: 'ev-2', at: '2026-01-02T00:00:00.000Z' }
    ]
  });
  const store = S.createStore({ backend: S.createMemoryBackend(), chromeStorage: local });
  await store.ready;

  const jobs = await store.listJobs();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].operationId, 'legacy-op');
  assert.equal(jobs[0].sourceUrl, 'https://example.com/page');
  assert.equal(jobs[0].status, 'Completed');
  assert.equal((await store.listEvidence()).length, 2);
  assert.equal((await store.listComponents()).length, 1);
  assert.equal(local.data.extractedData.operationId, 'legacy-op');
  assert.equal(local.data.extractionEvidence.length, 2);
  assert.equal(local.data.suidSchemaMeta.schemaVersion, S.SCHEMA_VERSION);
});

test('schemaVersion is written even when there is no legacy data', async () => {
  const local = makeLocal();
  const store = S.createStore({ backend: S.createMemoryBackend(), chromeStorage: local });
  await store.ready;
  assert.equal(local.data.suidSchemaMeta.schemaVersion, S.SCHEMA_VERSION);
  assert.equal((await store.listJobs()).length, 0);
});

test('corrupt records are quarantined and valid records survive load', async () => {
  const backend = S.createMemoryBackend({
    jobs: [
      Object.assign({ __key: 'good' }, job('good', '2026-02-01T00:00:00.000Z')),
      { __key: 'bad', operationId: 'bad', status: 'NotAStatus', createdAt: 'x' }
    ]
  });
  const store = S.createStore({ backend, chromeStorage: makeLocal() });
  await store.ready;
  const jobs = await store.listJobs();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].operationId, 'good');
  const quarantine = await backend.all('quarantine');
  assert.equal(quarantine.length, 1);
  assert.equal(quarantine[0].reason, 'invalid status');
  assert.equal(quarantine[0].raw.operationId, 'bad');
});

test('retention keeps the newest 50 jobs and 30 evidence items', async () => {
  const jobs = [];
  const evidence = [];
  for (let i = 0; i < 60; i++) {
    const at = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
    jobs.push(Object.assign({ __key: 'op-' + i }, job('op-' + i, at)));
    evidence.push({ __key: 'ev-' + i, createdAt: at, operationId: 'op-' + i });
  }
  const store = S.createStore({
    backend: S.createMemoryBackend({ jobs, evidence }), chromeStorage: makeLocal()
  });
  await store.ready;
  const listed = await store.listJobs();
  assert.equal(listed.length, 50);
  assert.ok(listed.some(item => item.operationId === 'op-59'));
  assert.ok(!listed.some(item => item.operationId === 'op-0'));
  assert.equal((await store.listEvidence()).length, 30);
});

test('quota failures evict old jobs and retry the write', async () => {
  const seed = [];
  for (let i = 0; i < 8; i++) {
    seed.push(Object.assign({ __key: 'op-' + i },
      job('op-' + i, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString())));
  }
  const backend = S.createMemoryBackend({ jobs: seed });
  const originalPut = backend.put.bind(backend);
  let firstAttempt = true;
  backend.put = async (storeName, key, record) => {
    if (storeName === 'jobs' && firstAttempt) {
      firstAttempt = false;
      const error = new Error('storage full');
      error.name = 'QuotaExceededError';
      throw error;
    }
    return originalPut(storeName, key, record);
  };
  const store = S.createStore({ backend, chromeStorage: makeLocal() });
  await store.ready;
  const result = await store.saveJob(job('new-job', '2026-03-01T00:00:00.000Z'));
  assert.equal(result.success, true);
  assert.ok(result.evicted > 0);
  assert.equal((await store.getJob('new-job')).operationId, 'new-job');
});

test('clearHistory keeps the library; deleteAllData removes everything local', async () => {
  const local = makeLocal({ extractedData: { operationId: 'legacy' }, extractionEvidence: [] });
  const store = S.createStore({ backend: S.createMemoryBackend(), chromeStorage: local });
  await store.ready;
  await store.saveJob(job('j1'));
  await store.appendEvidence({ evidenceId: 'e1', createdAt: '2026-01-01T00:00:00.000Z' });
  await store.saveComponent({ componentId: 'c1', name: 'Card', createdAt: '2026-01-01T00:00:00.000Z' });

  await store.clearHistory();
  assert.equal((await store.listJobs()).length, 0);
  assert.equal((await store.listEvidence()).length, 0);
  assert.equal((await store.listComponents()).length, 1);
  assert.equal(local.data.extractedData, undefined);
  assert.equal(local.data.extractionEvidence, undefined);

  await store.deleteAllData();
  assert.equal((await store.listComponents()).length, 0);
  assert.equal(local.data.suidSchemaMeta, undefined);
});
