/**
 * Same-origin cloud sync client. No shared workspace key is held in the
 * browser: authentication uses the HttpOnly server session cookie and every
 * request is authorized by /api/cloud.
 */

const CONFIG_KEY = 'lajur.v2.cloud';
const REVISION_KEY = 'lajur.v2.cloud.revision';
const DIRTY_KEY = 'lajur.v2.cloud.dirty';
const OFF_KEY = 'lajur.v2.cloud.off';

let serverMode = false;

export const CLOUD_ERROR = {
  CONFIG: 'Sinkron cloud memerlukan login server.',
  AUTH: 'Sesi berakhir. Silakan login kembali untuk sinkron cloud.',
};

export function setCloudServerMode(enabled) {
  serverMode = Boolean(enabled);
}

export function isCloudServerMode() {
  return serverMode;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function normalizeWorkspace(value) {
  const clean = String(value || 'lavishome').trim();
  return /^[a-z0-9][a-z0-9-]{1,63}$/.test(clean) ? clean : 'lavishome';
}

export function isDefaultCloudConfig() {
  if (!serverMode) return false;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(OFF_KEY) === '1') return false;
  } catch { /* ignore */ }
  return true;
}

export function readCloudConfig() {
  if (!serverMode) return null;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(OFF_KEY) === '1') return null;
  } catch { /* ignore */ }
  const raw = readJson(CONFIG_KEY, null);
  return {
    url: '',
    workspace: normalizeWorkspace(raw?.workspace),
    auto: raw?.auto !== false,
    server: true,
  };
}

export function cloudConfigured(config = readCloudConfig()) {
  return Boolean(config?.server && config?.workspace);
}

export function saveCloudConfig(patch = {}) {
  if (!serverMode) return null;
  const next = {
    workspace: normalizeWorkspace(patch.workspace),
    auto: patch.auto !== false,
  };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  localStorage.removeItem(OFF_KEY);
  return { ...next, url: '', server: true };
}

export function enableCloudSync() {
  try { localStorage.removeItem(OFF_KEY); } catch { /* ignore */ }
}

export function clearCloudConfig() {
  localStorage.removeItem(CONFIG_KEY);
  localStorage.removeItem(REVISION_KEY);
  localStorage.removeItem(DIRTY_KEY);
  localStorage.setItem(OFF_KEY, '1');
}

export function isCloudDirty() {
  try { return localStorage.getItem(DIRTY_KEY) === '1'; } catch { return false; }
}

export function setCloudDirty(dirty = true) {
  try {
    if (dirty) localStorage.setItem(DIRTY_KEY, '1');
    else localStorage.removeItem(DIRTY_KEY);
  } catch { /* ignore */ }
}

export function getLocalCloudRevision() {
  try {
    const value = Number(localStorage.getItem(REVISION_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch { return 0; }
}

export function setLocalCloudRevision(revision) {
  try { localStorage.setItem(REVISION_KEY, String(Number(revision) || 0)); } catch { /* ignore */ }
}

function endpoint(config) {
  return `${config.url || ''}/api/cloud?workspace=${encodeURIComponent(config.workspace)}`;
}

async function encodeBody(json) {
  if (typeof CompressionStream === 'undefined') return { body: json, encoding: null };
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  const body = await new Response(stream).arrayBuffer();
  return { body, encoding: 'gzip' };
}

async function request(method, { payload = null, config = readCloudConfig(), query = '' } = {}) {
  if (!serverMode) throw new Error(CLOUD_ERROR.CONFIG);
  if (!cloudConfigured(config)) throw new Error(CLOUD_ERROR.CONFIG);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30_000);
  const headers = { accept: 'application/json' };
  let body;
  if (payload) {
    const encoded = await encodeBody(JSON.stringify(payload));
    body = encoded.body;
    headers['content-type'] = 'application/json';
    if (encoded.encoding) headers['content-encoding'] = encoded.encoding;
  }

  let response;
  try {
    response = await fetch(`${endpoint(config)}${query}`, {
      method,
      headers,
      body,
      credentials: 'same-origin',
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(err.name === 'AbortError' ? 'Cloud timeout. Periksa koneksi.' : 'Cloud tidak terjangkau. Periksa koneksi.');
  } finally {
    window.clearTimeout(timer);
  }

  const text = await response.text();
  let result = null;
  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    result = text;
  }
  if (!response.ok) {
    if (response.status === 401) {
      const error = new Error(result?.error || CLOUD_ERROR.AUTH);
      error.code = 'UNAUTHORIZED';
      error.status = 401;
      throw error;
    }
    const error = new Error(result?.error || result?.message || `HTTP ${response.status}`);
    error.code = result?.code;
    error.status = response.status;
    error.details = result?.details;
    throw error;
  }
  return result;
}

export async function cloudPull(config = readCloudConfig()) {
  const result = await request('GET', { config });
  return {
    revision: Number(result?.revision) || 0,
    data: result?.data ?? null,
    updatedAt: result?.updatedAt ?? null,
    updatedBy: result?.updatedBy ?? null,
  };
}

export async function cloudPush(data, { baseRevision = 0, config = readCloudConfig() } = {}) {
  const result = await request('POST', {
    config,
    payload: { baseRevision: Number(baseRevision) || 0, data },
  });
  return Number(result?.revision) || 0;
}

export async function cloudHistory(config = readCloudConfig()) {
  const result = await request('GET', { config, query: '&action=history' });
  return Array.isArray(result?.revisions) ? result.revisions : [];
}

export async function cloudRevision(revision, config = readCloudConfig()) {
  const result = await request('GET', { config, query: `&revision=${encodeURIComponent(revision)}` });
  return {
    revision: Number(result?.revision) || 0,
    data: result?.data ?? null,
    updatedAt: result?.updatedAt ?? null,
    updatedBy: result?.updatedBy ?? null,
  };
}

export async function cloudRestoreRevision(revision, { baseRevision, config = readCloudConfig() } = {}) {
  const result = await request('POST', {
    config,
    query: '&action=restore',
    payload: { baseRevision: Number(baseRevision) || 0, revision: Number(revision) },
  });
  return { revision: Number(result?.revision) || 0, restoredFrom: Number(result?.restoredFrom) || Number(revision) };
}

export async function testCloud(config = readCloudConfig()) {
  return cloudPull(config);
}
