import {
  authDb, clientIp, createOrResetPin, getSessionUser, listAuthUsers, rateLimitDistributed, readJsonBody,
  refreshSessionCookie, sendJson, upsertAuthUser,
} from '../_auth.js';

export default async function handler(req, res) {
  try {
    const database = await authDb();
    const user = await getSessionUser(req, database);
    if (!user) return sendJson(res, 401, { error: 'Sesi tidak valid. Silakan login kembali.' });
    if (user.role !== 'manager') return sendJson(res, 403, { error: 'Hanya manajer yang dapat mengelola akun.' });
    if (!(await rateLimitDistributed(database, `admin:${user.id}:${clientIp(req)}`, { limit: 120, windowMs: 60_000 }))) {
      return sendJson(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
    }
    const sessionHeaders = refreshSessionCookie(req, user);

    if (req.method === 'GET') {
      return sendJson(res, 200, { users: await listAuthUsers(database) }, sessionHeaders);
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const body = await readJsonBody(req, 8192);
    if (body.action === 'upsert') {
      const result = await upsertAuthUser(database, user, body.user);
      return sendJson(res, 200, result, sessionHeaders);
    }
    const action = body.action === 'reset' ? 'reset' : body.action === 'create' ? 'create' : '';
    if (!action) return sendJson(res, 400, { error: 'Aksi akun tidak valid.' });
    const result = await createOrResetPin(database, { action, userId: body.userId, pin: body.pin });
    return sendJson(res, 200, result, sessionHeaders);
  } catch (err) {
    return sendJson(res, err.status ?? 500, {
      error: err.status ? err.message : 'Pengelolaan akun gagal karena gangguan server.',
      code: err.code,
    });
  }
}
