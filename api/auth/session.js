import { authDb, getSessionUser, refreshSessionCookie, sendJson } from '../_auth.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const database = await authDb();
    const user = await getSessionUser(req, database);
    if (!user) return sendJson(res, 401, { authenticated: false, mode: 'server' });
    return sendJson(res, 200, { authenticated: true, mode: 'server', user }, refreshSessionCookie(req, user));
  } catch (err) {
    return sendJson(res, err.status ?? 500, { error: err.status ? err.message : 'Layanan autentikasi tidak tersedia.' });
  }
}
