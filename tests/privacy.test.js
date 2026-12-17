import test from 'node:test';
import assert from 'node:assert/strict';
import { listLocalKeys, clearLocalDeviceData } from '../src/data/privacy.js';

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() { return map.size; },
    key(i) { return [...map.keys()][i] ?? null; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    snapshot() { return Object.fromEntries(map); },
  };
}

test('privacy helper lists only Lavishome keys and wipes local/session/IDB data', async () => {
  const local = fakeStorage({
    'lajur.v2.main': '{}',
    'lajur.v3.auth': '{}',
    'other.app': 'keep',
  });
  const session = fakeStorage({
    'lajur.v3.session': '{"userId":"u-mgr"}',
    'theme': 'dark',
  });
  assert.deepEqual(listLocalKeys(local).sort(), ['lajur.v2.main', 'lajur.v3.auth']);

  let deleted = null;
  const idb = {
    deleteDatabase(name) {
      deleted = name;
      const request = {};
      queueMicrotask(() => request.onsuccess?.());
      return request;
    },
  };
  const result = await clearLocalDeviceData({ localStorage: local, sessionStorage: session, indexedDB: idb });
  assert.equal(deleted, 'lajur-idb');
  assert.equal(result.idbDeleted, true);
  assert.equal(result.localRemoved, 2);
  assert.equal(result.sessionRemoved, 1);
  assert.deepEqual(local.snapshot(), { 'other.app': 'keep' });
  assert.deepEqual(session.snapshot(), { theme: 'dark' });
});
