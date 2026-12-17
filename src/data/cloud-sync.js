/**
 * Cloud sync orchestration: pull after login, debounced push after local writes.
 * Only the `main` dataset is synced; the simulation dataset stays local.
 *
 * Conflict safety: a 409 response NEVER triggers an automatic overwrite.
 * The app enters a `conflict` state and waits for an explicit owner choice
 * (pull remote or overwrite with local). Edits arriving while a push is in
 * flight are queued with a mutation generation counter and pushed afterwards.
 */

import { store } from './store.js';
import { datasetDiffKeys } from '../domain/dataset-guard.js';
import { BACKUP_FORMAT, BACKUP_VERSION } from './backup.js';
import {
  cloudConfigured, cloudPull, cloudPush, getLocalCloudRevision, isCloudDirty,
  readCloudConfig, setCloudDirty, setLocalCloudRevision,
} from './cloud.js';

const listeners = new Set();
const status = {
  state: 'off', message: 'Cloud sync belum aktif', revision: 0, at: null, conflict: null,
};
let started = false;
let applyingRemote = false;
let pushTimer = 0;
let pushing = false;
let pendingPush = false;
let mutationGen = 0;

function publish(patch) {
  Object.assign(status, patch, { at: new Date().toISOString() });
  for (const fn of listeners) fn({ ...status });
}

export function cloudStatus() {
  return { ...status, conflict: status.conflict ? { ...status.conflict } : null };
}

export function subscribeCloud(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function canSync() {
  return store.dataset === 'main' && cloudConfigured(readCloudConfig());
}

function applyRemote(data) {
  applyingRemote = true;
  try {
    store.restore({ format: BACKUP_FORMAT, version: BACKUP_VERSION, data });
  } finally {
    applyingRemote = false;
  }
}

function setConflict(remote, reason = 'berubah') {
  const revision = Number(remote?.revision) || 0;
  let changedKeys = [];
  try {
    if (remote?.data && store.db) changedKeys = datasetDiffKeys(remote.data, store.db).slice(0, 20);
  } catch { /* diff summary is best-effort */ }
  const detail = {
    revision,
    updatedAt: remote?.updatedAt ?? null,
    updatedBy: remote?.updatedBy ?? null,
    changedKeys,
  };
  setCloudDirty(true);
  publish({
    state: 'conflict',
    revision,
    conflict: detail,
    message: `Data cloud ${reason}${revision ? ` (revisi ${revision}${detail.updatedBy ? ` oleh ${detail.updatedBy}` : ''})` : ''}${changedKeys.length ? `. Perbedaan lokal vs cloud: ${changedKeys.slice(0, 4).join(', ')}${changedKeys.length > 4 ? ` +${changedKeys.length - 4}` : ''}` : ''}. Pilih tarik data cloud atau timpa dengan data lokal.`,
  });
}

function schedulePush(event) {
  if (event?.detail?.dataset && event.detail.dataset !== 'main') return;
  if (!canSync() || applyingRemote) return;
  setCloudDirty(true);
  mutationGen += 1;
  if (status.state === 'conflict') return;
  window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => { pushNow(); }, 1200);
}

async function pushNow({ force = false, baseRevisionOverride = null } = {}) {
  if (!canSync()) return;
  if (pushing) {
    pendingPush = true;
    return;
  }
  if (!force && baseRevisionOverride === null && status.state === 'conflict') return;
  pushing = true;
  const gen = mutationGen;
  const snapshot = store.db;
  const config = readCloudConfig();
  publish({ state: 'syncing', message: 'Mengirim ke cloud…' });
  try {
    const base = baseRevisionOverride === null ? getLocalCloudRevision() : Number(baseRevisionOverride) || 0;
    const revision = await cloudPush(snapshot, { baseRevision: base, config });
    setLocalCloudRevision(revision);
    if (mutationGen === gen) {
      setCloudDirty(false);
    } else {
      setCloudDirty(true);
      pendingPush = true;
    }
    publish({
      state: 'ok',
      message: `Tersimpan ke cloud · revisi ${revision}`,
      revision,
      conflict: null,
    });
  } catch (err) {
    if (err?.status === 409) {
      let remote = null;
      try { remote = await cloudPull(config); } catch { /* keep revision from conflict */ }
      const conflictRevision = Number(remote?.revision ?? err?.body?.revision) || status.revision || 0;
      setConflict(remote ?? { revision: conflictRevision }, 'berubah');
    } else if (err?.status === 401 || err?.code === 'UNAUTHORIZED') {
      publish({ state: 'error', message: 'Sesi berakhir. Login kembali untuk sinkron cloud.', conflict: null });
    } else if (err?.status === 403) {
      publish({ state: 'error', message: err.message || 'Peran Anda tidak diizinkan mengubah data ini.', conflict: null });
    } else {
      publish({ state: 'error', message: err.message || 'Gagal mengirim ke cloud', conflict: null });
    }
  } finally {
    pushing = false;
    if (pendingPush && canSync() && status.state !== 'conflict') {
      pendingPush = false;
      window.clearTimeout(pushTimer);
      pushTimer = window.setTimeout(() => { pushNow(); }, 250);
    }
  }
}

export async function pullNow({ silent = false, preferRemote = false } = {}) {
  const config = readCloudConfig();
  if (!canSync()) {
    publish({ state: 'off', message: 'Sinkron cloud memerlukan login server.', conflict: null });
    return null;
  }
  publish({ state: 'syncing', message: silent ? 'Memeriksa cloud…' : 'Menarik data dari cloud…' });
  try {
    const remote = await cloudPull(config);
    const localRevision = getLocalCloudRevision();
    if (!remote.data || remote.revision === 0) {
      setLocalCloudRevision(0);
      await pushNow({ force: true, baseRevisionOverride: 0 });
      return remote;
    }

    // Fresh device / explicit pull: cloud is authoritative.
    if (preferRemote || (localRevision === 0 && store.loadedFromSeed && !isCloudDirty())) {
      applyRemote(remote.data);
      setLocalCloudRevision(remote.revision);
      setCloudDirty(false);
      pendingPush = false;
      publish({ state: 'ok', message: `Ditarik dari cloud · revisi ${remote.revision}`, revision: remote.revision, conflict: null });
      return remote;
    }

    // Local-only data on an unlinked device must not silently overwrite cloud.
    if (localRevision === 0) {
      setConflict(remote, 'sudah memiliki data');
      return remote;
    }

    if (remote.revision === localRevision) {
      if (isCloudDirty() && !preferRemote) {
        await pushNow({ force: true, baseRevisionOverride: localRevision });
      } else {
        publish({ state: 'ok', message: `Sudah sinkron · revisi ${remote.revision}`, revision: remote.revision, conflict: null });
      }
      return remote;
    }

    if (remote.revision > localRevision) {
      if (isCloudDirty()) {
        // Stale dirty device: require explicit choice, never auto-overwrite.
        setConflict(remote, 'lebih baru dari data lokal');
        return remote;
      }
      applyRemote(remote.data);
      setLocalCloudRevision(remote.revision);
      setCloudDirty(false);
      pendingPush = false;
      publish({ state: 'ok', message: `Ditarik dari cloud · revisi ${remote.revision}`, revision: remote.revision, conflict: null });
      return remote;
    }

    // Cloud revision is behind this device's last known revision.
    setConflict(remote, 'berada di belakang data lokal');
    return remote;
  } catch (err) {
    if (err?.status === 401 || err?.code === 'UNAUTHORIZED') {
      publish({ state: 'error', message: 'Sesi berakhir. Login kembali untuk sinkron cloud.', conflict: null });
    } else {
      publish({ state: 'error', message: err.message || 'Gagal menarik data cloud', conflict: null });
    }
    return null;
  }
}

/** Explicit resolution: adopt the cloud copy (discard local unsynced edits). */
export async function resolveConflictRemote() {
  const config = readCloudConfig();
  if (!canSync()) return null;
  publish({ state: 'syncing', message: 'Menarik data cloud…' });
  try {
    const remote = await cloudPull(config);
    if (!remote.data) {
      publish({ state: 'error', message: 'Cloud belum memiliki data.', conflict: status.conflict });
      return null;
    }
    applyRemote(remote.data);
    setLocalCloudRevision(remote.revision);
    setCloudDirty(false);
    pendingPush = false;
    publish({ state: 'ok', message: `Data cloud ditarik · revisi ${remote.revision}`, revision: remote.revision, conflict: null });
    return remote;
  } catch (err) {
    publish({ state: 'error', message: err.message || 'Gagal menarik data cloud', conflict: status.conflict });
    return null;
  }
}

/** Explicit resolution: overwrite cloud with this device's snapshot. */
export async function resolveConflictLocal() {
  const config = readCloudConfig();
  if (!canSync()) return null;
  publish({ state: 'syncing', message: 'Mengunggah data lokal…' });
  try {
    const remote = await cloudPull(config);
    if (remote.data && remote.revision > 0) {
      setCloudDirty(true);
      mutationGen += 1;
      await pushNow({ force: true, baseRevisionOverride: remote.revision });
    } else {
      await pushNow({ force: true, baseRevisionOverride: 0 });
    }
    return cloudStatus();
  } catch (err) {
    publish({ state: 'error', message: err.message || 'Gagal mengunggah data lokal', conflict: status.conflict });
    return cloudStatus();
  }
}

export function startCloudSync() {
  if (!started) {
    started = true;
    window.addEventListener('lajur:persist', schedulePush);
    window.addEventListener('online', () => schedulePush());
  }
  const config = readCloudConfig();
  if (!cloudConfigured(config)) {
    publish({ state: 'off', message: 'Cloud sync memerlukan login server.', conflict: null });
    return Promise.resolve(null);
  }
  const localRevision = getLocalCloudRevision();
  return pullNow({ silent: true, preferRemote: localRevision === 0 && store.loadedFromSeed && !isCloudDirty() });
}

export function syncNow() {
  if (!canSync()) return Promise.resolve(null);
  if (status.state === 'conflict') return Promise.resolve(null);
  if (isCloudDirty()) return pushNow({ force: false });
  return pullNow({ silent: false });
}
