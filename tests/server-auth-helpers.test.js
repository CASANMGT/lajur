import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSessionUser, rateLimitDistributed, refreshSessionCookie, sessionCookie,
} from '../api/_auth.js';

const TOKEN = 'a'.repeat(64);
const reqWithCookie = (token = TOKEN, proto = 'https') => ({
  headers: {
    cookie: `lajur_session=${token}`,
    'x-forwarded-proto': proto,
  },
});

test('distributed rate limiter enforces limit per window and falls back in memory on DB failure', async () => {
  const calls = [];
  let count = 0;
  const db = {
    query: async (sql, params) => {
      calls.push({ sql, params });
      if (String(sql).startsWith('insert into lajur_rate_limits')) {
        count += 1;
        return { rows: [{ count }] };
      }
      return { rows: [] };
    },
  };
  assert.equal(await rateLimitDistributed(db, 'login:1.2.3.4', { limit: 2, windowMs: 60_000 }), true);
  assert.equal(await rateLimitDistributed(db, 'login:1.2.3.4', { limit: 2, windowMs: 60_000 }), true);
  assert.equal(await rateLimitDistributed(db, 'login:1.2.3.4', { limit: 2, windowMs: 60_000 }), false);
  assert.ok(calls.some((c) => String(c.sql).includes('on conflict (bucket, window_start)')));
  assert.equal(calls[0].params[0], 'login:1.2.3.4');

  const broken = { query: async () => { throw new Error('db down'); } };
  const key = `fallback:${Date.now()}`;
  assert.equal(await rateLimitDistributed(broken, key, { limit: 1, windowMs: 60_000 }), true);
  assert.equal(await rateLimitDistributed(broken, key, { limit: 1, windowMs: 60_000 }), false);
});

test('session cookies are HttpOnly, SameSite=Lax, and refreshable only for valid tokens', () => {
  const cookie = sessionCookie(TOKEN, { secure: true });
  assert.match(cookie, /^lajur_session=a{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=28800; Secure$/);
  const refreshed = refreshSessionCookie(reqWithCookie(), { id: 'u-mgr' });
  assert.match(refreshed['set-cookie'], /lajur_session=a{64};.*HttpOnly.*SameSite=Lax.*Max-Age=28800/);
  assert.deepEqual(refreshSessionCookie({ headers: { cookie: 'lajur_session=short' } }, { id: 'u-mgr' }), {});
  assert.deepEqual(refreshSessionCookie(reqWithCookie(), null), {});
});

test('getSessionUser rolls DB expiry and returns refreshed expiresAt', async () => {
  const updates = [];
  const oldExpiry = new Date(Date.now() - 1000);
  const db = {
    query: async (sql, params) => {
      if (String(sql).includes('select u.id')) {
        return {
          rows: [{
            id: 'u-mgr', name: 'Henry Martin', role: 'manager', company_id: 'co-jkt',
            job_title: 'Admin / Owner', active: true, default_pin: true, expires_at: oldExpiry,
          }],
        };
      }
      updates.push({ sql, params });
      return { rows: [] };
    },
  };
  const before = Date.now();
  const user = await getSessionUser(reqWithCookie(), db);
  assert.equal(user.id, 'u-mgr');
  assert.equal(user.defaultPin, true);
  assert.ok(Date.parse(user.expiresAt) >= before + 8 * 3600_000 - 2000);
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /update lajur_sessions set expires_at/);
  assert.match(updates[0].params[1], /^[a-f0-9]{64}$/);
  assert.notEqual(updates[0].params[1], TOKEN);
});
