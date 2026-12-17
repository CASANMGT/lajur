import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed } from '../src/domain/seed.js';
import { handleCloud } from '../api/cloud.js';

function installBrowserStubs() {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
  };
  globalThis.window = globalThis;
  globalThis.CompressionStream = undefined;
  return store;
}

const MANAGER = { id: 'u-mgr', name: 'Henry Martin', role: 'manager', companyId: 'co-jkt' };
const SALES = { id: 'u-sales', name: 'Henny', role: 'sales', companyId: 'co-jkt' };
const OPERATOR = { id: 'u-op', name: 'Fauzi', role: 'operator', companyId: 'co-jkt' };

function mockDb(initial = null) {
  const rows = new Map();
  if (initial) rows.set(initial.revision, initial);
  let current = initial ? { ...initial } : { revision: 0, data: null };
  return {
    get: async () => (current.revision ? { ...current } : null),
    push: async (workspace, baseRevision, data, actor, actorId) => {
      if (Number(baseRevision) !== Number(current.revision)) {
        return { status: 409, body: { error: 'revision conflict', revision: current.revision } };
      }
      const next = current.revision + 1;
      current = { revision: next, data, updatedAt: new Date().toISOString(), updatedBy: actor };
      rows.set(next, { ...current, actorId });
      return { status: 200, body: { revision: next } };
    },
    history: async () => [...rows.entries()].map(([revision, row]) => ({ revision, updatedAt: row.updatedAt, updatedBy: row.updatedBy, actorId: row.actorId })).sort((a, b) => b.revision - a.revision),
    getRevision: async (workspace, revision) => {
      const row = rows.get(Number(revision));
      return row ? { revision: row.revision, data: row.data, updatedAt: row.updatedAt, updatedBy: row.updatedBy } : null;
    },
  };
}

test('cloud config uses server session mode without storing a sync key', async () => {
  installBrowserStubs();
  const cloud = await import(`../src/data/cloud.js?t=${Date.now()}`);
  cloud.setCloudServerMode(false);
  assert.equal(cloud.cloudConfigured(), false);
  cloud.setCloudServerMode(true);
  assert.equal(cloud.cloudConfigured(), true);
  const saved = cloud.saveCloudConfig({ workspace: ' lavishome ', auto: true });
  assert.equal(saved.workspace, 'lavishome');
  assert.equal(saved.auto, true);
  assert.equal(saved.key, undefined);
  assert.equal(saved.url, '');
  assert.equal(cloud.readCloudConfig().key, undefined);
  assert.equal(cloud.isCloudDirty(), false);
  cloud.setCloudDirty(true);
  assert.equal(cloud.isCloudDirty(), true);
  cloud.setCloudDirty(false);
  assert.equal(cloud.isCloudDirty(), false);
});

test('cloud revision is stored locally and reset when cloud is disabled', async () => {
  installBrowserStubs();
  const cloud = await import(`../src/data/cloud.js?t=${Date.now()}`);
  cloud.setCloudServerMode(true);
  assert.equal(cloud.getLocalCloudRevision(), 0);
  cloud.setLocalCloudRevision(12);
  assert.equal(cloud.getLocalCloudRevision(), 12);
  cloud.saveCloudConfig({ workspace: 'lavishome' });
  cloud.clearCloudConfig();
  assert.equal(cloud.readCloudConfig(), null);
  assert.equal(cloud.getLocalCloudRevision(), 0);
});

test('cloud push uses credentialed same-origin request without a sync key header', async () => {
  installBrowserStubs();
  const cloud = await import(`../src/data/cloud.js?t=${Date.now()}`);
  cloud.setCloudServerMode(true);
  let captured = null;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200, text: async () => JSON.stringify({ revision: 5 }) };
  };
  const revision = await cloud.cloudPush({ meta: { version: 25 } }, { baseRevision: 4 });
  assert.equal(revision, 5);
  assert.equal(captured.url, '/api/cloud?workspace=lavishome');
  assert.equal(captured.options.method, 'POST');
  assert.equal(captured.options.credentials, 'same-origin');
  assert.equal(captured.options.headers['x-lajur-key'], undefined);
  const body = JSON.parse(captured.options.body);
  assert.equal(body.baseRevision, 4);
  assert.deepEqual(body.data, { meta: { version: 25 } });
});

test('cloud pull reads the shared revision over GET with cookie credentials', async () => {
  installBrowserStubs();
  const cloud = await import(`../src/data/cloud.js?t=${Date.now()}`);
  cloud.setCloudServerMode(true);
  let captured = null;
  globalThis.fetch = async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ revision: 9, data: { meta: { version: 25 } } }),
    };
  };
  const result = await cloud.cloudPull();
  assert.equal(result.revision, 9);
  assert.deepEqual(result.data, { meta: { version: 25 } });
  assert.equal(captured.options.credentials, 'same-origin');
  assert.equal(captured.options.headers['x-lajur-key'], undefined);
});

test('API rejects unauthenticated access before touching the database', async () => {
  const db = {
    get: async () => { throw new Error('must not read'); },
    push: async () => { throw new Error('must not write'); },
    history: async () => [],
    getRevision: async () => null,
  };
  const missing = await handleCloud({ method: 'GET', workspace: 'lavishome', user: null, db });
  assert.equal(missing.status, 401);
  const wrongWorkspace = await handleCloud({ method: 'GET', workspace: 'other', user: MANAGER, db });
  assert.equal(wrongWorkspace.status, 403);
});

test('API returns the shared dataset and validates pushes strictly', async () => {
  const seed = buildSeed({ dataset: 'main' });
  const db = mockDb({ revision: 3, data: seed, updatedAt: null, updatedBy: 'seed' });
  const common = { workspace: 'lavishome', user: MANAGER, db };

  const read = await handleCloud({ ...common, method: 'GET' });
  assert.equal(read.status, 200);
  assert.equal(read.body.revision, 3);

  const invalid = await handleCloud({ ...common, method: 'POST', baseRevision: 3, data: [] });
  assert.equal(invalid.status, 422);

  const malformed = await handleCloud({
    ...common, method: 'POST', baseRevision: 3,
    data: { meta: { version: 25 }, rolls: 2 },
  });
  assert.equal(malformed.status, 422);

  const next = structuredClone(seed);
  next.settings.lowStockMm = 12345;
  const written = await handleCloud({ ...common, method: 'POST', baseRevision: 3, data: next });
  assert.equal(written.status, 200);
  assert.equal(written.body.revision, 4);

  const conflict = await handleCloud({ ...common, method: 'POST', baseRevision: 3, data: next });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.revision, 4);
});

test('API restricts protected collections by role', async () => {
  const seed = buildSeed({ dataset: 'main' });
  const db = mockDb({ revision: 2, data: seed, updatedAt: null, updatedBy: 'seed' });

  const salesProtected = structuredClone(seed);
  salesProtected.settings.lowStockMm = 50000;
  const denied = await handleCloud({
    method: 'POST', workspace: 'lavishome', user: SALES, baseRevision: 2, data: salesProtected, db,
  });
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /settings/);

  const operatorProtected = structuredClone(seed);
  operatorProtected.users.push({ id: 'u-hack', name: 'Hack', role: 'manager' });
  const deniedOp = await handleCloud({
    method: 'POST', workspace: 'lavishome', user: OPERATOR, baseRevision: 2, data: operatorProtected, db,
  });
  assert.equal(deniedOp.status, 403);

  const salesCopy = structuredClone(seed);
  salesCopy.customers.push({ id: 'CUS-NEW', name: 'Toko Baru', companyId: 'co-jkt' });
  const allowedSales = await handleCloud({
    method: 'POST', workspace: 'lavishome', user: SALES, baseRevision: 2, data: salesCopy, db,
  });
  assert.equal(allowedSales.status, 200);
});

test('API keeps revision history and allows manager-only restore', async () => {
  const seed = buildSeed({ dataset: 'main' });
  const db = mockDb({ revision: 5, data: seed, updatedAt: null, updatedBy: 'seed' });
  db.getRevision = async (workspace, revision) => (Number(revision) === 5 ? { revision: 5, data: seed, updatedAt: null, updatedBy: 'seed' } : null);

  const history = await handleCloud({ method: 'GET', workspace: 'lavishome', user: SALES, action: 'history', db });
  assert.equal(history.status, 200);
  assert.ok(Array.isArray(history.body.revisions));

  const denied = await handleCloud({
    method: 'POST', workspace: 'lavishome', user: SALES, baseRevision: 5, action: 'restore', revision: 5, db,
  });
  assert.equal(denied.status, 403);

  const restored = await handleCloud({
    method: 'POST', workspace: 'lavishome', user: MANAGER, baseRevision: 5, action: 'restore', revision: 5, db,
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.restoredFrom, 5);
  assert.equal(restored.body.revision, 6);
});
