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
import { getDataset as idbGetDataset, putDataset as idbPutDataset } from './idb.js';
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
const pendingIdb = new Map();
let idbTimer = 0;

function markLocalSaved(dataset) {
  try { localStorage.setItem(savedAtKey(dataset), String(Date.now())); } catch { /* ignore */ }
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
  window.addEventListener('pagehide', flushIdb);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushIdb();
  });
}

function persist(dataset = state.dataset) {
  const snapshot = state.db;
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
    state.db = remote.value;
    state.loadedFromSeed = false;
    try {
      localStorage.setItem(keys.main, JSON.stringify(remote.value));
      localStorage.setItem(savedAtKey('main'), String(remote.savedAt));
      storage.lastError = null;
    } catch { /* keep IDB copy as durable source */ }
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
