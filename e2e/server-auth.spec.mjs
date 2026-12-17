import { test, expect } from '@playwright/test';

const USERS = {
  'u-mgr': { id: 'u-mgr', name: 'Henry Martin', role: 'manager', companyId: 'co-jkt', jobTitle: 'Admin / Owner', pin: '2468' },
  'u-sales': { id: 'u-sales', name: 'Henny', role: 'sales', companyId: 'co-jkt', jobTitle: 'Sales / Owner', pin: '8642' },
  'u-op': { id: 'u-op', name: 'Fauzi', role: 'operator', companyId: 'co-jkt', jobTitle: 'Operation', pin: '1357' },
  'u-bali': { id: 'u-bali', name: 'Nicolas', role: 'manager', companyId: 'co-bali', jobTitle: 'Owner Bali', pin: '4321' },
};

test.describe('server auth mode (mocked /api/auth)', () => {
  test('login uses server endpoint, default PIN banner clears after change, logout returns to login', async ({ page }) => {
    const calls = [];
    let loggedIn = false;
    let current = null;

    await page.addInitScript(() => {
      try { localStorage.setItem('lajur.v2.cloud.off', '1'); } catch { /* ignore */ }
    });

    await page.route('**/api/auth/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const method = request.method();
      calls.push({ method, path, headers: request.headers(), body: request.postData() });
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

      if (path === '/api/auth/session' && method === 'GET') {
        if (!loggedIn) return json(401, { error: 'Belum masuk.' });
        return json(200, { user: current });
      }
      if (path === '/api/auth/admin' && method === 'GET') {
        if (!loggedIn || current?.role !== 'manager') return json(403, { error: 'Khusus manajer.' });
        return json(200, { users: Object.values(USERS).map((u) => ({ ...u, defaultPin: current.defaultPin })) });
      }
      if (path === '/api/auth/login' && method === 'POST') {
        const body = JSON.parse(request.postData() || '{}');
        const account = USERS[body.userId];
        if (!account || account.pin !== body.pin) return json(401, { error: 'PIN salah.' });
        loggedIn = true;
        current = { ...account, defaultPin: true, expiresAt: new Date(Date.now() + 8 * 3600_000).toISOString() };
        return json(200, { user: current });
      }
      if (path === '/api/auth/change-pin' && method === 'POST') {
        if (!loggedIn) return json(401, { error: 'Belum masuk.' });
        const body = JSON.parse(request.postData() || '{}');
        if (body.currentPin !== current.pin) return json(400, { error: 'PIN saat ini salah.' });
        if (!/^\d{4,6}$/.test(String(body.nextPin || ''))) return json(400, { error: 'PIN baru harus 4-6 angka.' });
        current = { ...current, defaultPin: false, pin: body.nextPin };
        USERS[current.id].pin = body.nextPin;
        return json(200, { user: current });
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        loggedIn = false;
        current = null;
        return json(200, { ok: true });
      }
      return json(404, { error: 'Tidak ditemukan.' });
    });

    await page.goto('/');
    await expect(page.locator('.auth-legal')).toContainText('Login diverifikasi di server');
    await page.locator('[data-user="u-mgr"]').click();
    await page.locator('#login-pin').fill('2468');
    await page.locator('.auth-form button[type="submit"]').click();
    await expect(page.locator('h1')).toBeVisible();

    const loginCall = calls.find((c) => c.path === '/api/auth/login' && c.method === 'POST');
    expect(loginCall).toBeTruthy();
    expect(loginCall.body ?? '').toContain('2468');
    expect(JSON.stringify(loginCall.headers)).not.toContain('sync');

    // Default PIN banner is shown in server mode and opens the account modal.
    const banner = page.locator('[data-default-pin-banner]');
    await expect(banner).toBeVisible();
    await banner.locator('[data-action="account"]').click();
    await expect(page.locator('.modal')).toContainText('Akun & keamanan');
    await expect(page.locator('.modal')).toContainText('Server (cookie HttpOnly)');

    await page.locator('input[name="pinCurrent"]').fill('2468');
    await page.locator('input[name="pinNext"]').fill('5678');
    await page.locator('input[name="pinRepeat"]').fill('5678');
    await page.locator('.modal-foot button[type="submit"]').click();
    await expect(page.locator('[data-default-pin-banner]')).toHaveCount(0);
    expect(calls.some((c) => c.path === '/api/auth/change-pin' && c.method === 'POST')).toBe(true);
    await expect(page.locator('.toast', { hasText: 'PIN diperbarui' })).toBeVisible();

    // Reopen account modal and log out back to the login screen.
    await page.locator('.account-btn[data-action="account"]:visible').first().click();
    await page.locator('.modal [data-logout]').click();
    await expect(page.locator('.auth-form')).toBeVisible();
    expect(calls.some((c) => c.path === '/api/auth/logout' && c.method === 'POST')).toBe(true);
  });
});
