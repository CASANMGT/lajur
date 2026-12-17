/**
 * Shared dataset API for Neon Postgres, deployed as a Vercel Function.
 *
 * Access requires a server-issued authenticated session (HttpOnly cookie),
 * issued by /api/auth/login. The browser never sends a shared workspace secret.
 * Every accepted push stores an immutable revision snapshot for restore.
 */

import { gzipSync, gunzipSync } from 'node:zlib';
import { attachDatabasePool } from '@vercel/functions';
import {
  WORKSPACE, authDb, clientIp, getAuthPool, getSessionUser, rateLimitDistributed, refreshSessionCookie,
} from './_auth.js';
import { datasetDiffKeys, validateDataset } from '../src/domain/dataset-guard.js';

const WORKSPACE_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const MAX_COMPRESSED_BYTES = 12 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = 20 * 1024 * 1024;
const KEEP_REVISIONS = 50;

const ROLE_ALLOWED_WRITES = {
  sales: new Set([
    'audit', 'sequences', 'invoices', 'payments', 'customers', 'samples', 'sampleStocks',
    'sampleBooks', 'sampleRequests', 'deposits', 'deliveries', 'orders', 'projects', 'returns',
    'rolls', 'movements', 'partStock', 'tasks',
  ]),
  operator: new Set([
    'audit', 'sequences', 'rolls', 'movements', 'partStock', 'tasks', 'transfers',
    'opnameSessions', 'purchaseOrders', 'goodsReceipts', 'supplierInvoices', 'shipments',
    'returns', 'deliveries',
  ]),
};

function canWrite(user, changedKeys, isInitial) {
  if (user?.role === 'manager') return { ok: true };
  if (isInitial) return { ok: false, forbidden: ['dataset awal'] };
  const allowed = ROLE_ALLOWED_WRITES[user?.role];
  if (!allowed) return { ok: false, forbidden: changedKeys };
  const forbidden = changedKeys.filter((key) => !allowed.has(key));
  return forbidden.length ? { ok: false, forbidden } : { ok: true };
}

const SCHEMA_SQL = `
  create table if not exists lajur_cloud (
    workspace   text primary key,
    revision    bigint not null default 0,
    data        jsonb,
    updated_at  timestamptz not null default now(),
    updated_by  text
  );
  create table if not exists lajur_cloud_revisions (
    workspace   text not null,
    revision    bigint not null,
    data        jsonb not null,
    updated_at  timestamptz not null default now(),
    updated_by  text,
    actor_id    text,
    primary key (workspace, revision)
  );
  create index if not exists lajur_cloud_revisions_idx
    on lajur_cloud_revisions (workspace, revision desc);
  insert into lajur_cloud_revisions (workspace, revision, data, updated_at, updated_by)
  select workspace, revision, data, updated_at, updated_by
    from lajur_cloud
   where revision > 0 and data is not null
  on conflict (workspace, revision) do nothing;
`;

export function createPgDb(pool) {
  let schemaReady = null;
  const ensureSchema = () => {
    if (!schemaReady) {
      schemaReady = pool.query(SCHEMA_SQL).catch((err) => {
        schemaReady = null;
        throw err;
      });
    }
    return schemaReady;
  };

  return {
    async get(workspace) {
      await ensureSchema();
      const { rows } = await pool.query(
        'select revision, data, updated_at, updated_by from lajur_cloud where workspace = $1',
        [workspace],
      );
      if (!rows.length) return null;
      const row = rows[0];
      return {
        revision: Number(row.revision),
        data: row.data,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      };
    },

    async push(workspace, baseRevision, data, actor, actorId = null) {
      await ensureSchema();
      const client = await pool.connect();
      try {
        await client.query('begin');
        await client.query('insert into lajur_cloud (workspace) values ($1) on conflict (workspace) do nothing', [workspace]);
        const { rows } = await client.query(
          'select revision from lajur_cloud where workspace = $1 for update',
          [workspace],
        );
        const current = Number(rows[0].revision);
        if (baseRevision !== current) {
          await client.query('rollback');
          return { status: 409, body: { error: 'revision conflict', revision: current } };
        }
        const next = current + 1;
        await client.query(
          'update lajur_cloud set revision = $2, data = $3, updated_at = now(), updated_by = $4 where workspace = $1',
          [workspace, next, data, actor || null],
        );
        await client.query(
          `insert into lajur_cloud_revisions (workspace, revision, data, updated_at, updated_by, actor_id)
           values ($1, $2, $3, now(), $4, $5)`,
          [workspace, next, data, actor || null, actorId],
        );
        if (next > KEEP_REVISIONS + 20) {
          // Store metadata-only tombstones? Keep the data for recent revisions;
          // older rows are pruned to protect database storage.
          await client.query(
            `delete from lajur_cloud_revisions
              where workspace = $1 and revision < $2`,
            [workspace, next - KEEP_REVISIONS],
          );
        }
        await client.query('commit');
        return { status: 200, body: { revision: next } };
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    async history(workspace, limit = 30) {
      await ensureSchema();
      const { rows } = await pool.query(
        `select revision, updated_at, updated_by, actor_id
           from lajur_cloud_revisions
          where workspace = $1
          order by revision desc
          limit $2`,
        [workspace, Math.min(50, Math.max(1, Number(limit) || 30))],
      );
      return rows.map((row) => ({
        revision: Number(row.revision),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
        actorId: row.actor_id,
      }));
    },

    async getRevision(workspace, revision) {
      await ensureSchema();
      const { rows } = await pool.query(
        `select revision, data, updated_at, updated_by
           from lajur_cloud_revisions
          where workspace = $1 and revision = $2`,
        [workspace, revision],
      );
      if (!rows.length) return null;
      const row = rows[0];
      return {
        revision: Number(row.revision),
        data: row.data,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      };
    },
  };
}

/** Pure request logic; the adapter supplies db and authenticated user. */
export async function handleCloud({
  method, workspace, user, baseRevision, data, action = '', revision = null, db,
}) {
  if (!user || !user.id) {
    return { status: 401, body: { error: 'Sesi tidak valid. Silakan login kembali.' } };
  }
  if (!WORKSPACE_RE.test(String(workspace ?? ''))) {
    return { status: 400, body: { error: 'Workspace tidak valid.' } };
  }
  if (workspace !== WORKSPACE) {
    return { status: 403, body: { error: 'Workspace tidak diizinkan untuk akun ini.' } };
  }

  if (method === 'GET') {
    if (revision !== null && revision !== undefined && revision !== '') {
      const rev = Number(revision);
      if (!Number.isInteger(rev) || rev < 1) return { status: 400, body: { error: 'Revisi tidak valid.' } };
      const snapshot = await db.getRevision(workspace, rev);
      if (!snapshot) return { status: 404, body: { error: 'Revisi tidak ditemukan.' } };
      return { status: 200, body: snapshot };
    }
    if (action === 'history') {
      const revisions = await db.history(workspace, 30);
      return { status: 200, body: { revisions } };
    }
    const row = await db.get(workspace);
    return {
      status: 200,
      body: row ?? { revision: 0, data: null, updatedAt: null, updatedBy: null },
    };
  }

  if (method === 'POST') {
    if (!Number.isFinite(Number(baseRevision)) || Number(baseRevision) < 0) {
      return { status: 422, body: { error: 'baseRevision tidak valid.' } };
    }
    const base = Number(baseRevision);
    const actor = `${user.name} (${user.role})`;

    if (action === 'restore') {
      if (user.role !== 'manager') return { status: 403, body: { error: 'Hanya manajer yang dapat memulihkan revisi.' } };
      const rev = Number(revision);
      if (!Number.isInteger(rev) || rev < 1) return { status: 400, body: { error: 'Revisi tidak valid.' } };
      const snapshot = await db.getRevision(workspace, rev);
      if (!snapshot) return { status: 404, body: { error: 'Revisi tidak ditemukan.' } };
      const validation = validateDataset(snapshot.data);
      if (!validation.valid) return { status: 422, body: { error: 'Snapshot revisi tidak valid.', details: validation.errors.slice(0, 5) } };
      const pushed = await db.push(workspace, base, snapshot.data, `${actor} · restore rev ${rev}`, user.id);
      if (pushed.status === 409) return pushed;
      return { status: 200, body: { ...pushed.body, restoredFrom: rev } };
    }

    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { status: 422, body: { error: 'Data harus berupa objek dataset.' } };
    }
    const validation = validateDataset(data);
    if (!validation.valid) {
      return { status: 422, body: { error: 'Dataset tidak valid.', details: validation.errors.slice(0, 5) } };
    }
    const current = await db.get(workspace);
    const isInitial = !current || !current.data || Number(current.revision) === 0;
    if (current?.data && !isInitial) {
      const changed = datasetDiffKeys(current.data, data);
      const permission = canWrite(user, changed, false);
      if (!permission.ok) {
        return {
          status: 403,
          body: {
            error: `Peran ${user.role} tidak diizinkan mengubah data: ${permission.forbidden.slice(0, 5).join(', ')}.`,
            forbidden: permission.forbidden,
          },
        };
      }
    } else if (user.role !== 'manager') {
      return { status: 403, body: { error: 'Hanya manajer yang dapat menginisialisasi dataset cloud.' } };
    }
    return db.push(workspace, base, data, actor, user.id);
  }

  return { status: 405, body: { error: 'Metode tidak didukung.' } };
}

async function readRaw(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_COMPRESSED_BYTES) {
      throw Object.assign(new Error('Payload terlalu besar.'), { status: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function send(res, status, body) {
  const raw = Buffer.from(JSON.stringify(body));
  const gz = gzipSync(raw);
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('content-encoding', 'gzip');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(gz);
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
    const workspace = url.searchParams.get('workspace') ?? WORKSPACE;
    const method = req.method === 'POST' ? 'POST' : req.method === 'GET' ? 'GET' : req.method;
    const action = url.searchParams.get('action') ?? '';
    const revision = url.searchParams.get('revision');

    // Authenticate BEFORE touching the request body or decompressing anything.
    const database = await authDb();
    const user = await getSessionUser(req, database);
    if (!user) return send(res, 401, { error: 'Sesi tidak valid. Silakan login kembali.' });
    const refresh = refreshSessionCookie(req, user);
    if (refresh['set-cookie']) res.setHeader('set-cookie', refresh['set-cookie']);
    if (!(await rateLimitDistributed(database, `cloud:${user.id}:${clientIp(req)}`, { limit: 120, windowMs: 60_000 }))) {
      return send(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
    }

    let payload = {};
    if (method === 'POST') {
      const length = Number(req.headers['content-length'] ?? 0);
      if (Number.isFinite(length) && length > MAX_COMPRESSED_BYTES) {
        return send(res, 413, { error: 'Payload terlalu besar.' });
      }
      let raw = await readRaw(req);
      if (String(req.headers['content-encoding'] ?? '').toLowerCase().includes('gzip')) {
        try {
          raw = gunzipSync(raw, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
        } catch (err) {
          if (err?.code === 'ERR_BUFFER_TOO_LARGE' || /larger than/i.test(String(err?.message))) {
            return send(res, 413, { error: 'Payload hasil dekompresi terlalu besar.' });
          }
          return send(res, 400, { error: 'Payload gzip tidak valid.' });
        }
      }
      if (raw.length > MAX_DECOMPRESSED_BYTES) return send(res, 413, { error: 'Payload terlalu besar.' });
      try {
        payload = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        return send(res, 400, { error: 'JSON tidak valid.' });
      }
    }

    const result = await handleCloud({
      method,
      workspace,
      user,
      baseRevision: payload.baseRevision,
      data: payload.data,
      action: action || payload.action || '',
      revision: revision ?? payload.revision ?? null,
      db: createPgDb(await authDb()),
    });
    return send(res, result.status, result.body);
  } catch (err) {
    if (err?.status === 413) return send(res, 413, { error: 'Payload terlalu besar.' });
    if (err?.status === 503) return send(res, 503, { error: 'Layanan cloud belum tersedia.' });
    console.error('cloud-api-error', err?.message ?? err);
    return send(res, 500, { error: 'Kesalahan server.' });
  }
}

export { getAuthPool, attachDatabasePool };
