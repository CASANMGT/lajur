import { authDb, changeOwnPin, getSessionUser, readJsonBody, sendJson } from '../_auth.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const database = await authDb();
    const user = await getSessionUser(req, database);
    if (!user) return sendJson(res, 401, { error: 'Sesi tidak valid. Silakan login kembali.' });
    const body = await readJsonBody(req, 4096);
    await changeOwnPin(database, user.id, { currentPin: body.currentPin, nextPin: body.nextPin });
    return sendJson(res, 200, { ok: true });
  } catch (err) {
    return sendJson(res, err.status ?? 500, {
      error: err.status ? err.message : 'PIN gagal diubah karena gangguan server.',
      code: err.code,
    });
  }
}
