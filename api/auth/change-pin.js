import {
  authDb, changeOwnPin, clientIp, getSessionUser, rateLimitDistributed, readJsonBody, refreshSessionCookie, sendJson,
} from '../_auth.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const database = await authDb();
    const user = await getSessionUser(req, database);
    if (!user) return sendJson(res, 401, { error: 'Sesi tidak valid. Silakan login kembali.' });
    if (!(await rateLimitDistributed(database, `change-pin:${user.id}:${clientIp(req)}`, { limit: 30, windowMs: 60_000 }))) {
      return sendJson(res, 429, { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
    }
    const body = await readJsonBody(req, 4096);
    await changeOwnPin(database, user.id, { currentPin: body.currentPin, nextPin: body.nextPin });
    return sendJson(res, 200, { ok: true }, refreshSessionCookie(req, user));
  } catch (err) {
    return sendJson(res, err.status ?? 500, {
      error: err.status ? err.message : 'PIN gagal diubah karena gangguan server.',
      code: err.code,
    });
  }
}
