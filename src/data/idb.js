/**
 * IndexedDB persistence for the main dataset and binary image attachments.
 *
 * Large base64 image strings are extracted into a separate `blobs` object
 * store as real Blobs while the dataset itself lives in `kv`. When a device
 * has IndexedDB (all modern browsers), it acts as the durable local store and
 * localStorage remains a fast synchronous bootstrap/fallback cache.
 */

const DB_NAME = 'lajur-idb';
const DB_VERSION = 1;
const IMAGE_KEYS = new Set(['image', 'proofImage', 'photo', 'awbImage', 'logo']);

let dbPromise = null;

function available() {
  return typeof indexedDB !== 'undefined' && typeof Blob !== 'undefined' && typeof atob === 'function';
}

function openDb() {
  if (!available()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function dataUrlToBlob(dataUrl) {
  const [meta, b64] = String(dataUrl).split(',');
  const mime = /data:([^;]+)/.exec(meta)?.[1] || 'application/octet-stream';
  const binary = atob(b64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function extractBlobs(value, dataset, blobs, out) {
  if (value === null || value === undefined || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) extractBlobs(value[i], dataset, blobs, out);
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'string' && IMAGE_KEYS.has(key) && child.startsWith('data:image/') && child.length > 2048) {
      const id = `${dataset}:${hashString(child)}`;
      if (!blobs.has(id)) blobs.set(id, dataUrlToBlob(child));
      value[key] = { __lajurBlob: id };
    } else if (child && typeof child === 'object') {
      extractBlobs(child, dataset, blobs, out);
    }
  }
}

async function restoreBlobs(value, store) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) out.push(await restoreBlobs(item, store));
    return out;
  }
  if (typeof value !== 'object') return value;
  if (typeof value.__lajurBlob === 'string' && Object.keys(value).length === 1) {
    try {
      const row = await requestToPromise(store.get(value.__lajurBlob));
      if (row?.blob) return await blobToDataUrl(row.blob);
    } catch { /* ignore missing blob */ }
    return '';
  }
  for (const key of Object.keys(value)) value[key] = await restoreBlobs(value[key], store);
  return value;
}

export function idbAvailable() {
  return available();
}

export async function putDataset(key, db) {
  if (!available()) return false;
  const database = await openDb();
  if (!database) return false;
  try {
    let stripped;
    try {
      stripped = typeof structuredClone === 'function' ? structuredClone(db) : JSON.parse(JSON.stringify(db));
    } catch {
      stripped = db;
    }
    const blobs = new Map();
    extractBlobs(stripped, key, blobs, null);
    const tx = database.transaction(['kv', 'blobs'], 'readwrite');
    const kv = tx.objectStore('kv');
    const blobStore = tx.objectStore('blobs');
    const savedAt = Date.now();
    kv.put({ key, value: stripped, savedAt });
    for (const [id, blob] of blobs) blobStore.put({ id, blob });
    await txDone(tx);
    return savedAt;
  } catch {
    return false;
  }
}

export async function getDataset(key) {
  if (!available()) return null;
  const database = await openDb();
  if (!database) return null;
  try {
    const tx = database.transaction(['kv', 'blobs'], 'readonly');
    const row = await requestToPromise(tx.objectStore('kv').get(key));
    if (!row) return null;
    const value = await restoreBlobs(row.value, tx.objectStore('blobs'));
    return { value, savedAt: Number(row.savedAt) || 0 };
  } catch {
    return null;
  }
}

export async function clearBlobStore() {
  if (!available()) return false;
  const database = await openDb();
  if (!database) return false;
  try {
    const tx = database.transaction(['blobs'], 'readwrite');
    tx.objectStore('blobs').clear();
    await txDone(tx);
    return true;
  } catch {
    return false;
  }
}

export async function deleteDataset(key) {
  if (!available()) return;
  const database = await openDb();
  if (!database) return;
  try {
    const tx = database.transaction(['kv'], 'readwrite');
    tx.objectStore('kv').delete(key);
    await txDone(tx);
  } catch { /* ignore */ }
}
