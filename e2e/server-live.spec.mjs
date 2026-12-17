import { test, expect, request as playwrightRequest } from '@playwright/test';
import { buildSeed } from '../src/domain/seed.js';

/**
 * Real Postgres/Neon server E2E for /api/auth/* and /api/cloud.
 * Runs only when E2E_DATABASE_URL is provided (set it to a disposable Neon branch).
 */
test.describe('server API E2E (real Postgres)', () => {
  test.skip(!process.env.E2E_DATABASE_URL, 'E2E_DATABASE_URL not set — skipping real-DB server E2E');

  test('auth session, login/logout, cloud push/conflict/history/restore and role guard', async ({ baseURL }) => {
    test.setTimeout(90_000);
    process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
    const auth = await import('../api/_auth.js');
    const database = await auth.authDb();
    await auth.createOrResetPin(database, { action: 'reset', userId: 'u-mgr', pin: '4826' });
    await auth.createOrResetPin(database, { action: 'reset', userId: 'u-sales', pin: '7391' });

    const manager = await playwrightRequest.newContext({ baseURL });
    const sales = await playwrightRequest.newContext({ baseURL });

    // Unauthenticated requests are rejected before any data access.
    const anon = await manager.get('/api/auth/session');
    expect(anon.status()).toBe(401);
    const anonCloud = await manager.get('/api/cloud?workspace=lavishome');
    expect(anonCloud.status()).toBe(401);

    // Manager login creates HttpOnly session cookie; session endpoint rolls expiry + cookie.
    const badLogin = await manager.post('/api/auth/login', { data: { userId: 'u-mgr', pin: '0001' } });
    expect([400, 401]).toContain(badLogin.status());
    const login = await manager.post('/api/auth/login', { data: { userId: 'u-mgr', pin: '4826' } });
    expect(login.status()).toBe(200);
    const loginBody = await login.json();
    expect(loginBody.user.role).toBe('manager');
    const setCookie = login.headers()['set-cookie'] ?? '';
    expect(setCookie).toContain('lajur_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    const session = await manager.get('/api/auth/session');
    expect(session.status()).toBe(200);
    const sessionBody = await session.json();
    expect(sessionBody.user.id).toBe('u-mgr');
    expect(sessionBody.user.expiresAt).toBeTruthy();
    expect(session.headers()['set-cookie'] ?? '').toContain('lajur_session=');

    const admin = await manager.get('/api/auth/admin');
    expect(admin.status()).toBe(200);
    const adminUsers = (await admin.json()).users;
    expect(adminUsers.some((u) => u.id === 'u-mgr')).toBe(true);

    // Sales login for role-restricted push test.
    const salesLogin = await sales.post('/api/auth/login', { data: { userId: 'u-sales', pin: '7391' } });
    expect(salesLogin.status()).toBe(200);

    // Read current shared cloud dataset; if absent start from seeded dataset.
    const cloud0 = await manager.get('/api/cloud?workspace=lavishome');
    expect(cloud0.status()).toBe(200);
    const cloudBody0 = await cloud0.json();
    let revision = Number(cloudBody0.revision || 0);
    const baseDataset = cloudBody0.data && cloudBody0.data.meta && cloudBody0.data.users
      ? cloudBody0.data
      : buildSeed({ dataset: 'main' });

    // Push valid dataset (manager): revision increments.
    const next = structuredClone(baseDataset);
    next.settings = { ...(next.settings ?? {}), lowStockMm: (Number(next.settings?.lowStockMm) || 0) + 1000 };
    const push1 = await manager.post('/api/cloud?workspace=lavishome', {
      data: { baseRevision: revision, data: next },
    });
    expect(push1.status()).toBe(200);
    const rev1 = Number((await push1.json()).revision);
    expect(rev1).toBe(revision + 1);

    // Stale base revision returns 409 with latest revision; no silent overwrite.
    const conflict = await manager.post('/api/cloud?workspace=lavishome', {
      data: { baseRevision: revision, data: next },
    });
    expect(conflict.status()).toBe(409);
    expect(Number((await conflict.json()).revision)).toBe(rev1);

    // History contains the new revision.
    const history = await manager.get('/api/cloud?workspace=lavishome&action=history');
    expect(history.status()).toBe(200);
    const revisions = (await history.json()).revisions ?? [];
    expect(revisions.some((row) => Number(row.revision) === rev1)).toBe(true);

    // Second push then manager restore back to rev1 creates a new head revision.
    const next2 = structuredClone(next);
    next2.settings.lowStockMm += 1000;
    const push2 = await manager.post('/api/cloud?workspace=lavishome', {
      data: { baseRevision: rev1, data: next2 },
    });
    expect(push2.status()).toBe(200);
    const rev2 = Number((await push2.json()).revision);
    expect(rev2).toBe(rev1 + 1);

    const restore = await manager.post('/api/cloud?workspace=lavishome', {
      data: { baseRevision: rev2, action: 'restore', revision: rev1 },
    });
    expect(restore.status()).toBe(200);
    const restoreBody = await restore.json();
    expect(Number(restoreBody.restoredFrom)).toBe(rev1);
    expect(Number(restoreBody.revision)).toBe(rev2 + 1);

    // Sales cannot modify protected settings through cloud push.
    const current = await manager.get('/api/cloud?workspace=lavishome');
    const currentBody = await current.json();
    const forbidden = structuredClone(currentBody.data);
    forbidden.settings.lowStockMm = (Number(forbidden.settings?.lowStockMm) || 0) + 500;
    const denied = await sales.post('/api/cloud?workspace=lavishome', {
      data: { baseRevision: Number(currentBody.revision), data: forbidden },
    });
    expect(denied.status()).toBe(403);
    expect(JSON.stringify((await denied.json()).forbidden ?? [])).toContain('settings');

    // Logout removes session.
    const logout = await manager.post('/api/auth/logout');
    expect(logout.status()).toBe(200);
    const afterLogout = await manager.get('/api/auth/session');
    expect(afterLogout.status()).toBe(401);

    await manager.dispose();
    await sales.dispose();
  });
});
