/** Local-only privacy helpers: inspect and wipe browser-stored Lavishome data. */

const PREFIX = 'lajur.';
const IDB_NAME = 'lajur-idb';

export function listLocalKeys(storage) {
  if (!storage || typeof storage.length !== 'number') return [];
  const keys = [];
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && (key.startsWith(PREFIX) || key.startsWith('lajur'))) keys.push(key);
    }
  } catch { /* storage may be blocked */ }
  return keys;
}

export function localDataSummary() {
  const local = typeof localStorage !== 'undefined' ? listLocalKeys(localStorage) : [];
  const session = typeof sessionStorage !== 'undefined' ? listLocalKeys(sessionStorage) : [];
  return {
    localKeys: local.length,
    sessionKeys: session.length,
    hasIndexedDb: typeof indexedDB !== 'undefined',
  };
}

export async function clearLocalDeviceData({
  localStorage: local = typeof localStorage !== 'undefined' ? localStorage : null,
  sessionStorage: session = typeof sessionStorage !== 'undefined' ? sessionStorage : null,
  indexedDB: idb = typeof indexedDB !== 'undefined' ? indexedDB : null,
} = {}) {
  let removedKeys = 0;
  const removeFrom = (storage) => {
    const keys = listLocalKeys(storage);
    for (const key of keys) {
      try { storage.removeItem(key); removedKeys += 1; } catch { /* ignore */ }
    }
    return keys.length;
  };
  const localRemoved = removeFrom(local);
  const sessionRemoved = removeFrom(session);
  let idbDeleted = false;
  if (idb && typeof idb.deleteDatabase === 'function') {
    idbDeleted = await new Promise((resolve) => {
      try {
        const request = idb.deleteDatabase(IDB_NAME);
        request.onsuccess = () => resolve(true);
        request.onerror = () => resolve(false);
        request.onblocked = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
  return { removedKeys, localRemoved, sessionRemoved, idbDeleted };
}
