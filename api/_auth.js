/**
 * Server-side authentication for Lavishome.
 *
 * PINs are hashed with PBKDF2-SHA256 on the server, sessions are opaque random
 * tokens stored hashed in Postgres and delivered as HttpOnly cookies. The
 * browser never holds a shared workspace secret.
 */

import crypto from 'node:crypto';
import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';

const SESSION_COOKIE = 'lajur_session';
const SESSION_HOURS = 8;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60_000;
const ITERATIONS = 120_000;
export const WORKSPACE = 'lavishome';

export const DEFAULT_USERS = [
  { id: 'u-mgr', name: 'Henry Martin', role: 'manager', companyId: 'co-jkt', jobTitle: 'Admin / Owner', pin: '2468' },
  { id: 'u-sales', name: 'Henny', role: 'sales', companyId: 'co-jkt', jobTitle: 'Sales / Owner', pin: '8642' },
  { id: 'u-op', name: 'Fauzi', role: 'operator', companyId: 'co-jkt', jobTitle: 'Operation', pin: '1357' },
  { id: 'u-bali', name: 'Nicolas', role: 'manager', companyId: 'co-bali', jobTitle: 'Owner Bali', pin: '4321' },
];

export function validPinFormat(pin) {
  return /^\d{4,6}$/.test(String(pin ?? ''));
}

export function weakPin(pin) {
  const p = String(pin ?? '');
  if (!validPinFormat(p)) return true;
  if (/^(\d)\1+$/.test(p)) return true;
  return ['1234', '4321', '0000', '1111', '2468', '1357', '8642', '2580', '123456', '654321'].includes(p);
}

function hashPin(pin, saltHex) {
  return crypto.pbkdf2Sync(String(pin), Buffer.from(saltHex, 'hex'), ITERATIONS, 32, 'sha256').toString('hex');
}

function verifyHash(pin, saltHex, expectedHex) {
  const actual = Buffer.from(hashPin(pin, saltHex), 'hex');
  const expected = Buffer.from(String(expectedHex ?? ''), 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCookies(cookieHeader) {
  const result = {};
  for (const part of String(cookieHeader ?? '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try { result[key] = decodeURIComponent(value); } catch { result[key] = value; }
  }
  return result;
}

export function sessionTokenFromRequest(req) {
  const cookies = parseCookies(req?.headers?.cookie);
  const token = cookies[SESSION_COOKIE];
  return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) ? token : '';
}

function isSecureRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] ?? '').split(',')[0].trim();
  return proto === 'https' || Boolean(process.env.VERCEL);
}

export function sessionCookie(token, { maxAge = SESSION_HOURS * 3600, secure = true } = {}) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(secure = true) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

const AUTH_SCHEMA_SQL = `
  create table if not exists lajur_users (
    id              text primary key,
    name            text not null,
    role            text not null,
    company_id      text not null default 'co-jkt',
    job_title       text not null default '',
    active          boolean not null default true,
    pin_salt        text not null,
    pin_hash        text not null,
    default_pin     boolean not null default false,
    failed_attempts integer not null default 0,
    locked_until    timestamptz,
    pin_changed_at  timestamptz not null default now(),
    created_at      timestamptz not null default now()
  );
  alter table lajur_users add column if not exists company_id text not null default 'co-jkt';
  alter table lajur_users add column if not exists job_title text not null default '';
  alter table lajur_users add column if not exists default_pin boolean not null default false;
  alter table lajur_users add column if not exists failed_attempts integer not null default 0;
  alter table lajur_users add column if not exists locked_until timestamptz;

  create table if not exists lajur_sessions (
    token_hash  text primary key,
    user_id     text not null references lajur_users(id) on delete cascade,
    expires_at  timestamptz not null,
    created_at  timestamptz not null default now()
  );
  create index if not exists lajur_sessions_expiry_idx on lajur_sessions (expires_at);
  create index if not exists lajur_sessions_user_idx on lajur_sessions (user_id);

  create table if not exists lajur_rate_limits (
    bucket        text not null,
    window_start  timestamptz not null,
    count         integer not null default 0,
    primary key (bucket, window_start)
  );
  create index if not exists lajur_rate_limits_window_idx on lajur_rate_limits (window_start);
`;

let pool = null;
let readyPromise = null;

export function getAuthPool() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  pool = new pg.Pool({
    connectionString,
    max: 3,
    ssl: /sslmode=(require|verify-ca|verify-full)|neon\.tech|supabase\.com|azure\.com/i.test(connectionString)
      ? { rejectUnauthorized: true }
      : undefined,
  });
  attachDatabasePool(pool);
  return pool;
}

async function ensureAuthSchema(database) {
  await database.query(AUTH_SCHEMA_SQL);
  const existing = await database.query('select id from lajur_users');
  const ids = new Set(existing.rows.map((row) => row.id));
  for (const user of DEFAULT_USERS) {
    if (ids.has(user.id)) continue;
    const salt = newSalt();
    const hash = hashPin(user.pin, salt);
    await database.query(
      `insert into lajur_users (id, name, role, company_id, job_title, active, pin_salt, pin_hash, default_pin)
       values ($1, $2, $3, $4, $5, true, $6, $7, true)
       on conflict (id) do nothing`,
      [user.id, user.name, user.role, user.companyId, user.jobTitle, salt, hash],
    );
  }
}

export async function authDb() {
  const database = getAuthPool();
  if (!database) throw Object.assign(new Error('Database belum dikonfigurasi.'), { status: 503 });
  if (!readyPromise) {
    readyPromise = ensureAuthSchema(database).catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  await readyPromise;
  return database;
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    companyId: row.company_id ?? 'co-jkt',
    jobTitle: row.job_title ?? '',
    active: row.active !== false,
    defaultPin: Boolean(row.default_pin),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
  };
}

export async function getSessionUser(req, database = null) {
  const token = sessionTokenFromRequest(req);
  if (!token) return null;
  const db = database ?? await authDb();
  const tokenHash = hashToken(token);
  const result = await db.query(
    `select u.id, u.name, u.role, u.company_id, u.job_title, u.active, u.default_pin,
            s.expires_at
       from lajur_sessions s
       join lajur_users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.active = true`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return null;
  // Rolling session: every authenticated request extends DB expiry; callers
  // refresh the HttpOnly cookie with refreshSessionCookie(req, user).
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
  await db.query('update lajur_sessions set expires_at = $2 where token_hash = $1', [expiresAt, tokenHash]).catch(() => {});
  return publicUser({ ...row, expires_at: expiresAt });
}

export async function loginWithPin(req, database, { userId, pin }) {
  const cleanId = String(userId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(cleanId)) {
    throw Object.assign(new Error('Pilih pengguna terlebih dahulu.'), { status: 400, code: 'USER_REQUIRED' });
  }
  if (!validPinFormat(pin)) {
    throw Object.assign(new Error('PIN harus 4–6 angka.'), { status: 400, code: 'PIN_FORMAT' });
  }
  const result = await database.query(
    `select id, name, role, company_id, job_title, active, pin_salt, pin_hash, default_pin,
            failed_attempts, locked_until
       from lajur_users where id = $1`,
    [cleanId],
  );
  const user = result.rows[0];
  if (!user || user.active === false) {
    throw Object.assign(new Error('Akun ini tidak aktif atau tidak ditemukan.'), { status: 401, code: 'USER_INACTIVE' });
  }
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    const remaining = Math.ceil((new Date(user.locked_until).getTime() - Date.now()) / 1000);
    throw Object.assign(new Error(`Terlalu banyak percobaan. Coba lagi dalam ${remaining} detik.`), { status: 429, code: 'LOCKED' });
  }
  if (!verifyHash(pin, user.pin_salt, user.pin_hash)) {
    const attempts = Number(user.failed_attempts ?? 0) + 1;
    const locked = attempts >= MAX_ATTEMPTS ? new Date(Date.now() + LOCK_MS) : null;
    await database.query(
      'update lajur_users set failed_attempts = $2, locked_until = $3 where id = $1',
      [cleanId, locked ? 0 : attempts, locked],
    );
    const err = locked
      ? Object.assign(new Error('PIN salah 5 kali. Masuk dikunci 5 menit.'), { status: 429, code: 'LOCKED' })
      : Object.assign(new Error(`PIN salah. Sisa ${MAX_ATTEMPTS - attempts} percobaan.`), { status: 401, code: 'INVALID_PIN' });
    throw err;
  }
  await database.query('update lajur_users set failed_attempts = 0, locked_until = null where id = $1', [cleanId]);
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
  await database.query(
    'insert into lajur_sessions (token_hash, user_id, expires_at) values ($1, $2, $3)',
    [hashToken(token), cleanId, expiresAt],
  );
  await database.query('delete from lajur_sessions where expires_at < now()').catch(() => {});
  return {
    token,
    user: publicUser({ ...user, expires_at: expiresAt, failed_attempts: 0 }),
  };
}

export async function destroySession(req, database) {
  const token = sessionTokenFromRequest(req);
  if (!token) return;
  await database.query('delete from lajur_sessions where token_hash = $1', [hashToken(token)]);
}

export async function createOrResetPin(database, { action, userId, pin }) {
  const id = String(userId ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(id)) {
    throw Object.assign(new Error('ID pengguna tidak valid.'), { status: 400, code: 'INVALID_USER_ID' });
  }
  if (!validPinFormat(pin)) {
    throw Object.assign(new Error('PIN harus 4–6 angka.'), { status: 400, code: 'PIN_FORMAT' });
  }
  if (weakPin(pin)) {
    throw Object.assign(new Error('PIN terlalu mudah ditebak. Hindari 1234, 0000, atau angka berulang.'), { status: 400, code: 'PIN_WEAK' });
  }
  const salt = newSalt();
  const hash = hashPin(pin, salt);
  if (action === 'create') {
    const exists = await database.query('select id from lajur_users where id = $1', [id]);
    if (exists.rows.length) throw Object.assign(new Error('Pengguna sudah ada.'), { status: 409, code: 'USER_EXISTS' });
    await database.query(
      `insert into lajur_users (id, name, role, company_id, job_title, active, pin_salt, pin_hash, default_pin)
       values ($1, $2, 'sales', 'co-jkt', '', true, $3, $4, false)`,
      [id, id, salt, hash],
    );
  } else {
    const result = await database.query(
      `update lajur_users
          set pin_salt = $2, pin_hash = $3, default_pin = false, failed_attempts = 0,
              locked_until = null, pin_changed_at = now()
        where id = $1 returning id`,
      [id, salt, hash],
    );
    if (!result.rowCount) throw Object.assign(new Error('Pengguna tidak ditemukan.'), { status: 404, code: 'USER_NOT_FOUND' });
    await database.query('delete from lajur_sessions where user_id = $1', [id]);
  }
  return { ok: true, userId: id };
}

export async function changeOwnPin(database, userId, { currentPin, nextPin }) {
  if (!validPinFormat(currentPin)) throw Object.assign(new Error('PIN saat ini tidak valid.'), { status: 400, code: 'PIN_FORMAT' });
  if (!validPinFormat(nextPin)) throw Object.assign(new Error('PIN baru harus 4–6 angka.'), { status: 400, code: 'PIN_FORMAT' });
  if (weakPin(nextPin)) throw Object.assign(new Error('PIN terlalu mudah ditebak. Hindari 1234, 0000, atau angka berulang.'), { status: 400, code: 'PIN_WEAK' });
  if (String(currentPin) === String(nextPin)) throw Object.assign(new Error('PIN baru harus berbeda dari PIN saat ini.'), { status: 400, code: 'PIN_SAME' });
  const result = await database.query('select pin_salt, pin_hash from lajur_users where id = $1', [userId]);
  const row = result.rows[0];
  if (!row) throw Object.assign(new Error('Akun tidak ditemukan.'), { status: 404, code: 'USER_NOT_FOUND' });
  if (!verifyHash(currentPin, row.pin_salt, row.pin_hash)) {
    throw Object.assign(new Error('PIN saat ini salah.'), { status: 401, code: 'INVALID_PIN' });
  }
  const salt = newSalt();
  const hash = hashPin(nextPin, salt);
  await database.query(
    `update lajur_users set pin_salt = $2, pin_hash = $3, default_pin = false,
            pin_changed_at = now(), failed_attempts = 0, locked_until = null where id = $1`,
    [userId, salt, hash],
  );
  return { ok: true };
}

export async function upsertAuthUser(database, actor, user = {}) {
  if (actor?.role !== 'manager') throw Object.assign(new Error('Hanya manajer yang dapat mengelola akun.'), { status: 403 });
  const id = String(user.id ?? '').trim();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(id)) throw Object.assign(new Error('ID pengguna tidak valid.'), { status: 400 });
  const name = String(user.name ?? '').trim();
  if (name.length < 2 || name.length > 120) throw Object.assign(new Error('Nama pengguna tidak valid.'), { status: 400 });
  const role = String(user.role ?? '');
  if (!['manager', 'operator', 'sales'].includes(role)) throw Object.assign(new Error('Peran tidak valid.'), { status: 400 });
  const companyId = String(user.companyId ?? 'co-jkt');
  if (!['co-jkt', 'co-bali'].includes(companyId)) throw Object.assign(new Error('PT tidak valid.'), { status: 400 });
  const jobTitle = String(user.jobTitle ?? '').slice(0, 120);
  const active = user.active !== false;

  const current = await database.query(
    'select id, role, company_id, active from lajur_users where id = $1', [id],
  );
  const existing = current.rows[0];
  if (!existing) throw Object.assign(new Error('Buat PIN pengguna terlebih dahulu.'), { status: 404, code: 'USER_NOT_FOUND' });
  if (existing.active !== false && existing.role === 'manager' && (!active || role !== 'manager')) {
    const others = await database.query(
      "select count(*)::int as n from lajur_users where id <> $1 and role = 'manager' and active = true", [id],
    );
    if (!others.rows[0]?.n) throw Object.assign(new Error('Minimal satu manajer aktif harus tersisa.'), { status: 400 });
  }
  await database.query(
    `update lajur_users set name = $2, role = $3, company_id = $4, job_title = $5, active = $6 where id = $1`,
    [id, name, role, companyId, jobTitle, active],
  );
  const securityChanged = existing.role !== role || existing.company_id !== companyId || !active;
  if (securityChanged) {
    await database.query('delete from lajur_sessions where user_id = $1', [id]);
  }
  return { ok: true, userId: id };
}

export async function listAuthUsers(database) {
  const result = await database.query(
    `select id, name, role, company_id, job_title, active, default_pin, pin_changed_at
       from lajur_users order by created_at asc`,
  );
  return result.rows.map((row) => ({
    id: row.id, name: row.name, role: row.role, companyId: row.company_id,
    jobTitle: row.job_title, active: row.active !== false, defaultPin: Boolean(row.default_pin),
    pinChangedAt: row.pin_changed_at,
  }));
}

export async function readJsonBody(req, maxBytes = 8192) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('JSON tidak valid.'), { status: 400 });
  }
}

export function sendJson(res, status, body, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  res.end(JSON.stringify(body));
}

export function clientIp(req) {
  return String(req?.headers?.['x-forwarded-for'] ?? req?.socket?.remoteAddress ?? '').split(',')[0].trim();
}

export function refreshSessionCookie(req, user) {
  if (!user) return {};
  const token = sessionTokenFromRequest(req);
  return token ? { 'set-cookie': sessionCookie(token, { secure: isSecureRequest(req) }) } : {};
}

const buckets = new Map();
export function rateLimit(key, { limit = 30, windowMs = 60_000 } = {}) {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  entry.count += 1;
  if (entry.count > limit) return false;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
  }
  return true;
}

/**
 * Shared rate limiter backed by Postgres fixed-window buckets; falls back to
 * the in-process limiter only if the DB query fails.
 */
export async function rateLimitDistributed(database, key, { limit = 30, windowMs = 60_000 } = {}) {
  try {
    const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
    const result = await database.query(
      `insert into lajur_rate_limits (bucket, window_start, count)
       values ($1, $2, 1)
       on conflict (bucket, window_start)
       do update set count = lajur_rate_limits.count + 1
       returning count`,
      [key, windowStart],
    );
    if (Math.random() < 0.01) {
      database.query("delete from lajur_rate_limits where window_start < now() - interval '1 day'").catch(() => {});
    }
    return Number(result.rows?.[0]?.count ?? 0) <= limit;
  } catch {
    return rateLimit(key, { limit, windowMs });
  }
}

export function secureRequest(req) {
  return isSecureRequest(req);
}
