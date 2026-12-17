/**
 * Strict, dependency-free dataset guard shared by backup restore and the
 * server-side cloud endpoint. It rejects malformed shapes, unsafe IDs/URLs and
 * oversized payloads before a document can enter storage or render.
 */

import { SCHEMA_VERSION } from '../version.js';

const ARRAY_KEYS = new Set([
  'companies', 'users', 'warehouses', 'categories', 'collections', 'products', 'skus', 'parts', 'partStock',
  'rolls', 'movements', 'customers', 'suppliers', 'supplierPrices', 'drivers', 'transportCompanies',
  'fleetAssets', 'projects', 'invoices', 'payments', 'samples', 'sampleStocks', 'sampleBooks',
  'sampleRequests', 'sellPriceHistory', 'deposits', 'transfers', 'internalPOs', 'purchaseOrders',
  'goodsReceipts', 'supplierInvoices', 'shipments', 'tasks', 'orders', 'deliveries',
  'productionOrders', 'productionPieces', 'payrollEntries', 'workCenters', 'returns',
  'opnameSessions', 'audit', 'fxRates',
]);

const OBJECT_KEYS = new Set(['meta', 'settings', 'sequences']);

const REQUIRED_ARRAYS = [
  'users', 'warehouses', 'categories', 'collections', 'skus', 'parts', 'partStock', 'rolls',
  'movements', 'customers', 'suppliers', 'supplierPrices', 'invoices', 'payments', 'samples',
  'sampleStocks', 'deposits', 'transfers', 'purchaseOrders', 'goodsReceipts', 'supplierInvoices',
  'tasks', 'returns', 'opnameSessions', 'audit',
];

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,119}$/;
const URL_KEYS = /^(url|href|link|trackingUrl|trackingLink|photoUrl|imageUrl)$/i;
const IMAGE_KEYS = new Set(['image', 'proofImage', 'photo', 'logo']);
const MAX_STRING = 2_500_000;
const MAX_IMAGE_DATA = 2_000_000;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function safeUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  if (raw.startsWith('#/')) return true;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function safeImage(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  if (raw.startsWith('data:')) {
    return /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(raw) && raw.length <= MAX_IMAGE_DATA;
  }
  if (raw.startsWith('/') && !raw.startsWith('//')) return !raw.includes('..');
  return safeUrl(raw);
}

export function validateDataset(data, { maxBytes = 25 * 1024 * 1024 } = {}) {
  const errors = [];
  if (!isPlainObject(data)) return { valid: false, errors: ['Dataset harus berupa objek.'] };

  let byteLength = 0;
  try {
    byteLength = new TextEncoder().encode(JSON.stringify(data)).length;
  } catch {
    return { valid: false, errors: ['Dataset tidak dapat diserialisasi.'] };
  }
  if (byteLength > maxBytes) errors.push(`Dataset terlalu besar (${Math.round(byteLength / 1024 / 1024)} MB, maksimal ${Math.round(maxBytes / 1024 / 1024)} MB).`);

  if (!isPlainObject(data.meta)) errors.push('meta harus berupa objek.');
  else {
    const version = Number(data.meta.version);
    if (!Number.isFinite(version) || version < 1 || version > SCHEMA_VERSION) {
      errors.push(`Versi skema tidak didukung (${data.meta.version ?? 'kosong'}).`);
    }
    if (data.meta.dataset && !['main', 'sim'].includes(data.meta.dataset)) errors.push('meta.dataset tidak valid.');
  }
  if (!isPlainObject(data.settings)) errors.push('settings harus berupa objek.');
  if (!isPlainObject(data.sequences)) errors.push('sequences harus berupa objek.');

  for (const key of Object.keys(data)) {
    if (!ARRAY_KEYS.has(key) && !OBJECT_KEYS.has(key)) errors.push(`Koleksi tidak dikenal: ${key}.`);
  }
  for (const key of REQUIRED_ARRAYS) {
    if (!Array.isArray(data[key])) errors.push(`Koleksi ${key} wajib berupa array.`);
  }
  for (const key of ARRAY_KEYS) {
    if (data[key] !== undefined && !Array.isArray(data[key])) errors.push(`Koleksi ${key} harus berupa array.`);
  }

  let visited = 0;
  const ancestors = new WeakSet();
  const walk = (value, path, depth) => {
    if (errors.length >= 40) return;
    if (depth > 30) { errors.push(`Struktur terlalu dalam di ${path}.`); return; }
    if (value === null || value === undefined) return;
    if (typeof value === 'string') {
      if (value.length > MAX_STRING) errors.push(`Teks terlalu panjang di ${path}.`);
      return;
    }
    if (typeof value === 'number' && !Number.isFinite(value)) {
      errors.push(`Angka tidak valid di ${path}.`);
      return;
    }
    if (typeof value !== 'object') return;
    if (ancestors.has(value)) { errors.push(`Referensi melingkar di ${path}.`); return; }
    ancestors.add(value);
    visited += 1;
    if (visited > 400_000) { errors.push('Dataset terlalu kompleks.'); ancestors.delete(value); return; }
    if (Array.isArray(value)) {
      if (value.length > 300_000) { errors.push(`Array terlalu panjang di ${path}.`); ancestors.delete(value); return; }
      value.forEach((item, index) => walk(item, `${path}[${index}]`, depth + 1));
      ancestors.delete(value);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      const childPath = `${path}.${key}`;
      if (key === 'id' && child !== null && child !== undefined && child !== '') {
        if (typeof child !== 'string' || !ID_RE.test(child)) errors.push(`ID tidak aman/valid di ${childPath}.`);
      }
      if (typeof child === 'string') {
        if (URL_KEYS.test(key) && !safeUrl(child)) errors.push(`URL tidak aman di ${childPath}.`);
        if (IMAGE_KEYS.has(key) && !safeImage(child)) errors.push(`Gambar tidak valid di ${childPath}.`);
        if (/^\s*(javascript|vbscript|data:text\/html)/i.test(child) && !IMAGE_KEYS.has(key)) {
          errors.push(`Nilai berpotensi berbahaya di ${childPath}.`);
        }
      }
      walk(child, childPath, depth + 1);
    }
    ancestors.delete(value);
  };
  walk(data, 'data', 0);

  return { valid: errors.length === 0, errors: errors.slice(0, 40), bytes: byteLength };
}

export function datasetDiffKeys(previous, next) {
  const keys = new Set([...Object.keys(previous ?? {}), ...Object.keys(next ?? {})]);
  const changed = [];
  for (const key of keys) {
    const a = previous?.[key];
    const b = next?.[key];
    if (a === b) continue;
    try {
      if (JSON.stringify(a) !== JSON.stringify(b)) changed.push(key);
    } catch {
      changed.push(key);
    }
  }
  return changed;
}
