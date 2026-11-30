// IndexedDB-backed persistence for jobs, components and results.
// chrome.storage.local is used only for small metadata / migration flags.
// Loadable via importScripts() or require().
(function (root) {
  'use strict';
  if (root.SuidStorage) return;

  const security = root.SuidSecurity ||
    (typeof require === 'function' ? require('./security.js') : null);

  const SCHEMA_VERSION = 2;          // legacy 1.0.0 used chrome.storage.local keys
  const DB_NAME = 'suid-component-store';
  const DB_VERSION = 1;
  const STORES = ['jobs', 'components', 'results', 'evidence', 'quarantine'];
  const META_KEY = 'suidSchemaMeta';
  const LEGACY_RESULT_KEY = 'extractedData';
  const LEGACY_EVIDENCE_KEY = 'extractionEvidence';
  const MAX_JOBS = 50;
  const MAX_EVIDENCE = 30;

  const STATUSES = new Set(['Queued', 'Processing', 'Awaiting Reload',
    'Awaiting Calibration', 'Validating', 'Completed', 'Partial', 'Failed', 'Cancelled']);

  const nowIso = () => new Date().toISOString();
  function keyFor(prefix) {
    return (root.crypto && typeof root.crypto.randomUUID === 'function')
      ? prefix + '-' + root.crypto.randomUUID()
      : prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  const clone = value => (typeof structuredClone === 'function'
    ? structuredClone(value) : JSON.parse(JSON.stringify(value)));
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  // ── Backends ───────────────────────────────────────────────────────────────
  // Both backends implement: put, get, all, delete, clear (all async).
  function createMemoryBackend(seed) {
    const data = Object.create(null);
    STORES.forEach(name => { data[name] = new Map(); });
    if (seed) {
      Object.keys(seed).forEach(name => {
        if (!data[name]) return;
        (seed[name] || []).forEach(record => data[name].set(record.__key, clone(record)));
      });
    }
    return {
      _data: data,
      async put(store, key, record) {
        if (!data[store]) throw new Error('Unknown store: ' + store);
        data[store].set(key, clone(Object.assign({}, record, { __key: key })));
        return key;
      },
      async get(store, key) {
        const value = data[store] && data[store].get(key);
        return value ? clone(value) : null;
      },
      async all(store) {
        return Array.from((data[store] || new Map()).values()).map(clone);
      },
      async delete(store, key) {
        if (data[store]) data[store].delete(key);
      },
      async clear(store) {
        if (data[store]) data[store].clear();
      }
    };
  }

  function createIdbBackend(options) {
    const opts = options || {};
    const factory = opts.idbFactory ||
      (typeof indexedDB !== 'undefined' ? indexedDB : null);
    const dbName = opts.dbName || DB_NAME;
    let dbPromise = null;

    function open() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (!factory || typeof factory.open !== 'function') {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const request = factory.open(dbName, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          STORES.forEach(name => {
            if (db.objectStoreNames.contains(name)) return;
            const os = db.createObjectStore(name, { keyPath: '__key' });
            if (name === 'jobs' || name === 'evidence') {
              os.createIndex('createdAt', 'createdAt', { unique: false });
            }
          });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
        request.onblocked = () => reject(new Error('IndexedDB open blocked'));
      });
      return dbPromise;
    }

    function run(storeName, mode, operation) {
      return open().then(db => new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction([storeName], mode); }
        catch (err) { reject(err); return; }
        const request = operation(tx.objectStore(storeName));
        let result;
        if (request) {
          request.onsuccess = () => { result = request.result; };
          request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
        }
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      }));
    }

    return {
      async put(store, key, record) {
        return run(store, 'readwrite', os => os.put(Object.assign({}, record, { __key: key })));
      },
      get(store, key) { return run(store, 'readonly', os => os.get(key)); },
      all(store) { return run(store, 'readonly', os => os.getAll()); },
      delete(store, key) { return run(store, 'readwrite', os => os.delete(key)); },
      clear(store) { return run(store, 'readwrite', os => os.clear()); }
    };
  }

  // ── chrome.storage.local metadata helpers ──────────────────────────────────
  function storageLocal(options) {
    if (options && options.chromeStorage) return options.chromeStorage;
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    return null;
  }

  function metaGet(local, keys) {
    return new Promise(resolve => {
      if (!local || typeof local.get !== 'function') { resolve({}); return; }
      let settled = false;
      const done = value => { if (!settled) { settled = true; resolve(value || {}); } };
      try {
        const maybe = local.get(keys, response => done(response));
        if (maybe && typeof maybe.then === 'function') maybe.then(done).catch(() => done({}));
      } catch (_) { done({}); }
    });
  }

  function metaSet(local, values) {
    return new Promise(resolve => {
      if (!local || typeof local.set !== 'function') { resolve(false); return; }
      let settled = false;
      const done = value => { if (!settled) { settled = true; resolve(!!value); } };
      try {
        const maybe = local.set(values, () => done(true));
        if (maybe && typeof maybe.then === 'function') maybe.then(() => done(true)).catch(() => done(false));
      } catch (_) { done(false); }
    });
  }

  function metaRemove(local, keys) {
    return new Promise(resolve => {
      if (!local || typeof local.remove !== 'function') { resolve(false); return; }
      let settled = false;
      const done = value => { if (!settled) { settled = true; resolve(!!value); } };
      try {
        const maybe = local.remove(keys, () => done(true));
        if (maybe && typeof maybe.then === 'function') maybe.then(() => done(true)).catch(() => done(false));
      } catch (_) { done(false); }
    });
  }

  // ── Record validation ──────────────────────────────────────────────────────
  function validateRecord(type, record) {
    if (!isObject(record)) return 'not an object';
    if (type === 'jobs') {
      if (typeof record.operationId !== 'string' || !record.operationId) return 'missing operationId';
      if (!STATUSES.has(record.status)) return 'invalid status';
      if (typeof record.createdAt !== 'string') return 'invalid createdAt';
      return null;
    }
    if (type === 'components') {
      if (typeof record.componentId !== 'string' || !record.componentId) return 'missing componentId';
      if (typeof record.name !== 'string') return 'invalid name';
      return null;
    }
    if (type === 'results' || type === 'evidence') {
      if (typeof record.__key !== 'string' || !record.__key) return 'missing key';
      return null;
    }
    return 'unknown store';
  }

  function publicRecord(record) {
    if (!isObject(record)) return record;
    const copy = clone(record);
    delete copy.__key;
    return copy;
  }

  function sortNewest(records) {
    return records.slice().sort((a, b) =>
      String(b.createdAt || b.at || '').localeCompare(String(a.createdAt || a.at || '')));
  }

  // ── High level store ───────────────────────────────────────────────────────
  function createStore(options) {
    const opts = options || {};
    const backend = opts.backend || createIdbBackend(opts);
    const local = storageLocal(opts);
    const limits = Object.assign({ maxJobs: MAX_JOBS, maxEvidence: MAX_EVIDENCE }, opts.limits || {});
    const store = {};

    function safePut(type, key, record) {
      return backend.put(type, key, Object.assign({}, record, { __key: key }))
        .then(() => ({ success: true, key }))
        .catch(async err => {
          // Quota: evict the oldest records of this store and retry once.
          if (!/quota|full|exceeded/i.test(String(err && (err.name || err.message || err)))) {
            return { success: false, error: String(err && err.message || err) };
          }
          try {
            const all = sortNewest(await backend.all(type));
            const evictCount = Math.max(1, Math.ceil(all.length / 4));
            for (const old of all.slice(-evictCount)) {
              await backend.delete(type, old.__key);
            }
            await backend.put(type, key, Object.assign({}, record, { __key: key }));
            return { success: true, key, evicted: evictCount };
          } catch (second) {
            return { success: false, error: String(second && second.message || second) };
          }
        });
    }

    async function loadValid(type) {
      const records = await backend.all(type);
      const valid = [];
      for (const record of records) {
        const reason = validateRecord(type, record);
        if (!reason) { valid.push(publicRecord(record)); continue; }
        // Corrupt records are quarantined, never silently dropped.
        try {
          await backend.put('quarantine', keyFor('bad-' + type), {
            type, reason, raw: record, at: nowIso()
          });
        } catch (_) { /* quarantine is best-effort */ }
        try { await backend.delete(type, record.__key); } catch (_) {}
      }
      return valid;
    }

    async function enforceRetention() {
      const jobs = sortNewest(await backend.all('jobs'));
      for (const job of jobs.slice(limits.maxJobs)) {
        await backend.delete('jobs', job.__key);
      }
      const evidence = sortNewest(await backend.all('evidence'));
      for (const item of evidence.slice(limits.maxEvidence)) {
        await backend.delete('evidence', item.__key);
      }
    }

    function legacyJob(data, index) {
      const createdAt = (data && data.createdAt) || nowIso();
      const source = (data && data.source) || {};
      return {
        operationId: (data && data.operationId) || keyFor('legacy'),
        sourceTabId: null, sourceFrameId: 0,
        sourceUrl: security ? security.redactUrl(source.url || data.sourceUrl || '') : '',
        componentName: (data && data.componentName) ||
          (data && data.status && data.status.component) || 'Legacy Component',
        componentIdentity: (data && data.componentId) || ('legacy-' + index),
        createdAt, updatedAt: createdAt, status: 'Completed',
        selectedStrategy: (data && data.strategy && data.strategy.selected &&
          (data.strategy.selected.strategy || data.strategy.selected)) || null,
        executedStrategy: null, appliedStrategy: null,
        result: data, evidence: [], diagnostics: [{ note: 'migrated from 1.0.0 extractedData' }],
        error: null, retryInfo: { attempts: 0, history: [] },
        __key: (data && data.operationId) || keyFor('legacy')
      };
    }

    // 1.0.0 data is copied into IndexedDB. The original keys are preserved until
    // an explicit Clear History / Delete All Local Data.
    async function migrateLegacy() {
      const legacy = await metaGet(local, [LEGACY_RESULT_KEY, LEGACY_EVIDENCE_KEY]);
      const summary = { resultMigrated: false, evidenceMigrated: 0, legacyPreserved: true };
      const data = legacy[LEGACY_RESULT_KEY];
      if (isObject(data) || Array.isArray(data)) {
        const items = Array.isArray(data) ? data : [data];
        for (let i = 0; i < items.length; i++) {
          const job = legacyJob(items[i], i);
          await safePut('jobs', job.operationId, job);
          if (items[i] && items[i].componentId) {
            await safePut('components', items[i].componentId, {
              componentId: items[i].componentId,
              name: job.componentName,
              category: 'Uncategorized',
              sourceUrl: job.sourceUrl, createdAt: job.createdAt,
              result: items[i]
            });
          }
        }
        summary.resultMigrated = true;
      }
      const evidence = legacy[LEGACY_EVIDENCE_KEY];
      if (Array.isArray(evidence)) {
        for (let i = 0; i < evidence.length; i++) {
          const item = evidence[i];
          if (!isObject(item)) continue;
          const key = item.evidenceId || item.operationId || keyFor('ev');
          await safePut('evidence', key + '-' + i, Object.assign({}, item, {
            __key: key + '-' + i, migratedFrom: LEGACY_EVIDENCE_KEY
          }));
          summary.evidenceMigrated++;
        }
      }
      return summary;
    }

    store.backend = backend;
    store.schemaVersion = SCHEMA_VERSION;
    store.limits = limits;

    store.init = async function init() {
      const meta = await metaGet(local, [META_KEY]);
      const current = meta[META_KEY];
      if (!current || current.schemaVersion !== SCHEMA_VERSION) {
        const migration = await migrateLegacy();
        await metaSet(local, {
          [META_KEY]: Object.assign({ schemaVersion: SCHEMA_VERSION, at: nowIso() }, migration)
        });
      }
      await enforceRetention();
      return { schemaVersion: SCHEMA_VERSION };
    };

    store.listJobs = async function listJobs() {
      return sortNewest(await loadValid('jobs')).map(publicRecord);
    };
    store.getJob = async function getJob(operationId) {
      const record = await backend.get('jobs', operationId);
      if (!record) return null;
      if (validateRecord('jobs', record)) {
        await backend.delete('jobs', operationId);
        return null;
      }
      return publicRecord(record);
    };
    store.saveJob = function saveJob(job) {
      if (!job || typeof job.operationId !== 'string') {
        return Promise.resolve({ success: false, error: 'invalid job' });
      }
      return safePut('jobs', job.operationId, job);
    };
    store.saveResult = function saveResult(operationId, result) {
      if (typeof operationId !== 'string') {
        return Promise.resolve({ success: false, error: 'invalid operationId' });
      }
      return safePut('results', operationId, { operationId, result, at: nowIso() });
    };
    store.deleteJob = async function deleteJob(operationId) {
      await backend.delete('jobs', operationId);
      await backend.delete('results', operationId);
      return { success: true, operationId };
    };

    store.listComponents = async function listComponents() {
      return sortNewest(await loadValid('components')).map(publicRecord);
    };
    store.saveComponent = function saveComponent(component) {
      if (!component || typeof component.componentId !== 'string') {
        return Promise.resolve({ success: false, error: 'invalid component' });
      }
      return safePut('components', component.componentId, component);
    };
    store.deleteComponent = async function deleteComponent(componentId) {
      await backend.delete('components', componentId);
      return { success: true, componentId };
    };

    store.listEvidence = async function listEvidence() {
      return sortNewest(await loadValid('evidence')).map(publicRecord);
    };
    store.appendEvidence = async function appendEvidence(entry) {
      const key = (entry && entry.evidenceId) || keyFor('ev');
      const response = await safePut('evidence', key, Object.assign({}, entry, { __key: key }));
      await enforceRetention();
      return Object.assign({ evidenceId: key }, response);
    };

    store.clearHistory = async function clearHistory() {
      await Promise.all(['jobs', 'results', 'evidence'].map(name => backend.clear(name)));
      await metaRemove(local, [LEGACY_RESULT_KEY, LEGACY_EVIDENCE_KEY]);
      await metaSet(local, {
        [META_KEY]: { schemaVersion: SCHEMA_VERSION, historyClearedAt: nowIso() }
      });
      return { success: true };
    };
    store.deleteAllData = async function deleteAllData() {
      await Promise.all(STORES.map(name => backend.clear(name)));
      await metaRemove(local, [LEGACY_RESULT_KEY, LEGACY_EVIDENCE_KEY, META_KEY]);
      return { success: true };
    };

    store.ready = store.init();
    return store;
  }

  const api = {
    SCHEMA_VERSION, DB_NAME, DB_VERSION, STORES, META_KEY,
    LEGACY_RESULT_KEY, LEGACY_EVIDENCE_KEY, MAX_JOBS, MAX_EVIDENCE,
    createMemoryBackend, createIdbBackend, createStore,
    validateRecord, publicRecord
  };
  root.SuidStorage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
