/**
 * Local persistence for two independent datasets: `main` and `sim`.
 * A mutation is applied to a clone; only a successful commit replaces state.
 */

import { clone } from '../domain/core.js';
import { buildSeed, COMPANIES } from '../domain/seed.js';
import { SUPPLIER_TYPES, supplierTypeFromName } from '../domain/purchasing.js';
import { purgeSheerData } from '../domain/cleanup.js';
import { DEFAULT_SETTINGS } from '../domain/settings.js';
import { SCHEMA_VERSION } from '../version.js';
import { exportBackup, importBackup as restoreBackup } from './backup.js';
import { clearBlobStore, getDataset as idbGetDataset, putDataset as idbPutDataset } from './idb.js';
import { createLockConfig, decryptJson, encryptJson, isEncryptedEnvelope, unlockStorageKey } from './crypto.js';
import { migrate } from './migrate.js';

export { migrate };

const PREFIX = 'lajur.v2';
const keys = {
  main: `${PREFIX}.main`,
  sim: `${PREFIX}.sim`,
  ui: `${PREFIX}.ui`,
};

const defaultUi = {
  role: 'manager',
  warehouseId: 'wh-jkt',
  density: 'comfortable',
  lang: 'id',
};

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export const storage = {
  available: (() => {
    try {
      const k = '__lajur_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  })(),
  lastError: null,
};

const state = {
  dataset: 'main',
  db: null,
  loadedFromSeed: false,
  ui: { ...defaultUi },
  listeners: new Set(),
};

const savedAtKey = (dataset) => `${keys[dataset]}.savedAt`;
const LOCK_KEY = `${PREFIX}.lock`;
const pendingIdb = new Map();
let idbTimer = 0;
const lock = { key: null, locked: false, pending: new Map(), timer: 0, flushing: false };

function markLocalSaved(dataset) {
  try { localStorage.setItem(savedAtKey(dataset), String(Date.now())); } catch { /* ignore */ }
}

function readLockConfig() {
  const raw = readJson(LOCK_KEY);
  return raw?.enabled ? raw : null;
}

function encryptionActive() {
  return Boolean(readLockConfig());
}

async function encryptAndStore(dataset, snapshot) {
  if (!lock.key) throw new Error('Kunci enkripsi lokal tidak tersedia.');
  const envelope = await encryptJson(snapshot, lock.key);
  if (storage.available) {
    localStorage.setItem(keys[dataset], JSON.stringify(envelope));
    markLocalSaved(dataset);
    if (dataset === state.dataset) storage.lastError = null;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lajur:persist', { detail: { dataset, ok: true } }));
    }
  }
  scheduleIdbSave(dataset, envelope);
}

function flushEncrypted() {
  if (lock.timer) {
    clearTimeout(lock.timer);
    lock.timer = 0;
  }
  if (lock.flushing || !lock.pending.size) return;
  const entries = [...lock.pending.entries()];
  lock.pending.clear();
  lock.flushing = true;
  (async () => {
    try {
      for (const [dataset, snapshot] of entries) await encryptAndStore(dataset, snapshot);
    } catch (err) {
      storage.lastError = err;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lajur:storage-error', { detail: { dataset: entries[0]?.[0], error: err } }));
      }
    } finally {
      lock.flushing = false;
      if (lock.pending.size && !lock.timer) lock.timer = setTimeout(flushEncrypted, 20);
    }
  })();
}

function queueEncryptedPersist(dataset, snapshot) {
  lock.pending.set(dataset, snapshot);
  if (!lock.flushing && !lock.timer) lock.timer = setTimeout(flushEncrypted, 20);
}

function flushIdb() {
  if (idbTimer) {
    clearTimeout(idbTimer);
    idbTimer = 0;
  }
  for (const [dataset, snapshot] of pendingIdb) {
    idbPutDataset(dataset, snapshot).catch(() => {});
  }
  pendingIdb.clear();
}

function scheduleIdbSave(dataset, snapshot) {
  pendingIdb.set(dataset, snapshot);
  if (typeof window === 'undefined') {
    flushIdb();
    return;
  }
  if (!idbTimer) idbTimer = window.setTimeout(flushIdb, 250);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { flushIdb(); flushEncrypted(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { flushIdb(); flushEncrypted(); }
  });
}

function persist(dataset = state.dataset) {
  const snapshot = state.db;
  if (encryptionActive()) {
    if (!lock.key) {
      const err = new Error('Kunci enkripsi lokal tidak tersedia.');
      storage.lastError = err;
      return false;
    }
    queueEncryptedPersist(dataset, snapshot);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('lajur:persist', { detail: { dataset, ok: true } }));
    }
    return true;
  }
  let ok = false;
  if (storage.available) {
    try {
      localStorage.setItem(keys[dataset], JSON.stringify(snapshot));
      markLocalSaved(dataset);
      if (dataset === state.dataset) storage.lastError = null;
      ok = true;
    } catch (err) {
      storage.lastError = err;
      ok = false;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('lajur:storage-error', { detail: { dataset, error: err } }));
      }
    }
  }
  // Durable local copy in IndexedDB (coalesced/debounced, flushed on pagehide).
  scheduleIdbSave(dataset, snapshot);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('lajur:persist', { detail: { dataset, ok } }));
  }
  return ok;
}

/** Forward-compatible migration for datasets created before v2.1. */
function loadDataset(dataset) {
  let db = readJson(keys[dataset]);
  if (!db) {
    db = buildSeed({ dataset });
    if (storage.available) {
      try {
        localStorage.setItem(keys[dataset], JSON.stringify(db));
        markLocalSaved(dataset);
      } catch (err) {
        storage.lastError = err;
      }
    }
  } else {
    const previous = db.meta?.version;
    if (Number(previous) !== SCHEMA_VERSION) {
      db = migrate(db);
      if (db.meta.version !== previous && storage.available) {
        try {
          localStorage.setItem(keys[dataset], JSON.stringify(db));
          markLocalSaved(dataset);
        } catch (err) {
          storage.lastError = err;
        }
      }
    }
  }
  return db;
}

export const store = {
  init() {
    const ui = readJson(keys.ui);
    if (ui && ui.role) state.ui = { ...defaultUi, ...ui };
    state.dataset = 'main';
    if (readLockConfig()) {
      lock.locked = true;
      lock.key = null;
      state.db = null;
      state.loadedFromSeed = false;
      return state;
    }
    lock.locked = false;
    lock.key = null;
    state.loadedFromSeed = !readJson(keys.main);
    state.db = loadDataset('main');
    return state;
  },

  get state() {
    return state;
  },
  get db() {
    return state.db;
  },
  get dataset() {
    return state.dataset;
  },
  get ui() {
    return state.ui;
  },
  get simExists() {
    return Boolean(readJson(keys.sim));
  },
  get loadedFromSeed() {
    return Boolean(state.loadedFromSeed);
  },
  needsUnlock() {
    return Boolean(lock.locked);
  },
  isEncryptionEnabled() {
    return encryptionActive();
  },
  async unlock(passphrase) {
    const config = readLockConfig();
    if (!config) {
      lock.locked = false;
      return state.db;
    }
    const key = await unlockStorageKey(passphrase, config);
    let db = null;
    let dataset = 'main';
    const rawMain = readJson(keys.main);
    if (isEncryptedEnvelope(rawMain)) db = await decryptJson(rawMain, key);
    if (!db) {
      const remoteMain = await idbGetDataset('main');
      if (isEncryptedEnvelope(remoteMain?.value)) db = await decryptJson(remoteMain.value, key);
    }
    if (!db) {
      const rawSim = readJson(keys.sim);
      if (isEncryptedEnvelope(rawSim)) {
        db = await decryptJson(rawSim, key);
        dataset = 'sim';
      }
    }
    if (!db) throw new Error('Data terenkripsi tidak ditemukan di perangkat ini.');
    lock.key = key;
    lock.locked = false;
    state.db = db;
    state.dataset = dataset;
    state.loadedFromSeed = false;
    storage.lastError = null;
    return db;
  },
  async enableEncryption(passphrase) {
    if (encryptionActive()) throw new Error('Enkripsi lokal sudah aktif.');
    if (!storage.available) throw new Error('Penyimpanan lokal tidak tersedia.');
    const { config, key } = await createLockConfig(passphrase);
    const snapshots = new Map();
    if (state.db) snapshots.set(state.dataset, state.db);
    for (const ds of ['main', 'sim']) {
      if (snapshots.has(ds)) continue;
      const raw = readJson(keys[ds]);
      if (raw && !isEncryptedEnvelope(raw)) snapshots.set(ds, raw);
    }
    const encrypted = new Map();
    for (const [ds, snapshot] of snapshots) encrypted.set(ds, await encryptJson(snapshot, key));
    localStorage.setItem(LOCK_KEY, JSON.stringify(config));
    lock.key = key;
    lock.locked = false;
    for (const [ds, envelope] of encrypted) {
      localStorage.setItem(keys[ds], JSON.stringify(envelope));
      markLocalSaved(ds);
      await idbPutDataset(ds, envelope).catch(() => false);
    }
    await clearBlobStore();
    storage.lastError = null;
    return true;
  },
  async disableEncryption() {
    const config = readLockConfig();
    if (!config) return false;
    if (!lock.key) throw new Error('Buka kunci data lokal terlebih dahulu.');
    const plainByDataset = new Map();
    for (const ds of ['main', 'sim']) {
      if (ds === state.dataset && state.db) {
        plainByDataset.set(ds, state.db);
        continue;
      }
      const raw = readJson(keys[ds]);
      if (isEncryptedEnvelope(raw)) plainByDataset.set(ds, await decryptJson(raw, lock.key));
      else if (raw && !isEncryptedEnvelope(raw)) plainByDataset.set(ds, raw);
    }
    for (const [ds, db] of plainByDataset) {
      localStorage.setItem(keys[ds], JSON.stringify(db));
      markLocalSaved(ds);
      await idbPutDataset(ds, db).catch(() => false);
    }
    localStorage.removeItem(LOCK_KEY);
    lock.key = null;
    lock.locked = false;
    storage.lastError = null;
    return true;
  },

  /**
   * Hydrate local dataset from IndexedDB when it is newer than the
   * localStorage cache (e.g. localStorage was full on the last save).
   */
  async hydrate() {
    if (state.dataset !== 'main') return false;
    let localTs = 0;
    try { localTs = Number(localStorage.getItem(savedAtKey('main')) || 0); } catch { /* ignore */ }
    const remote = await idbGetDataset('main');
    if (!remote || !remote.value) return false;
    if (!state.loadedFromSeed && remote.savedAt <= localTs) return false;
    let value = remote.value;
    const encrypted = isEncryptedEnvelope(value);
    if (encrypted) {
      if (!lock.key) return false;
      try { value = await decryptJson(value, lock.key); } catch { return false; }
    }
    state.db = value;
    state.loadedFromSeed = false;
    if (encrypted) {
      try {
        localStorage.setItem(savedAtKey('main'), String(remote.savedAt));
        storage.lastError = null;
      } catch { /* ignore */ }
      queueEncryptedPersist('main', value);
    } else {
      try {
        localStorage.setItem(keys.main, JSON.stringify(value));
        localStorage.setItem(savedAtKey('main'), String(remote.savedAt));
        storage.lastError = null;
      } catch { /* keep IDB copy as durable source */ }
    }
    return true;
  },

  subscribe(fn) {
    state.listeners.add(fn);
    return () => state.listeners.delete(fn);
  },

  emit() {
    for (const fn of state.listeners) fn(state);
  },

  setUi(patch, { rerender = true } = {}) {
    state.ui = { ...state.ui, ...patch };
    try {
      localStorage.setItem(keys.ui, JSON.stringify(state.ui));
    } catch {
      /* ignore quota */
    }
    if (rerender) this.emit();
  },

  /** Apply a domain mutation to a clone, then commit or discard. */
  update(fn, { silent = false } = {}) {
    const draft = clone(state.db);
    const result = fn(draft);
    state.db = draft;
    persist();
    if (!silent) this.emit();
    return result;
  },

  switchDataset(dataset) {
    if (dataset === 'sim') {
      state.db = loadDataset('sim');
    } else {
      state.db = loadDataset('main');
    }
    state.dataset = dataset;
    this.emit();
  },

  ensureSimulation() {
    if (!readJson(keys.sim)) {
      const db = buildSeed({ dataset: 'sim' });
      db.meta.seededAt = new Date().toISOString();
      state.db = db;
      state.dataset = 'sim';
      persist('sim');
      this.emit();
      return db;
    }
    this.switchDataset('sim');
    return state.db;
  },

  resetSimulation() {
    state.db = buildSeed({ dataset: 'sim' });
    state.dataset = 'sim';
    persist('sim');
    this.emit();
  },

  resetMain() {
    state.db = buildSeed({ dataset: 'main' });
    state.dataset = 'main';
    persist('main');
    this.emit();
  },

  exportCurrent() {
    return exportBackup(state.db);
  },

  restore(payload) {
    const db = migrate(restoreBackup(payload));
    const dataset = db.meta?.dataset === 'sim' ? 'sim' : 'main';
    state.db = db;
    state.dataset = dataset;
    persist(dataset);
    this.emit();
    return dataset;
  },
};

export default store;
