import { authDb, clearSessionCookie, destroySession, secureRequest, sendJson } from '../_auth.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const database = await authDb();
    await destroySession(req, database);
    return sendJson(res, 200, { ok: true }, {
      'set-cookie': clearSessionCookie(secureRequest(req)),
    });
  } catch {
    return sendJson(res, 200, { ok: true }, {
      'set-cookie': clearSessionCookie(secureRequest(req)),
    });
  }
}
