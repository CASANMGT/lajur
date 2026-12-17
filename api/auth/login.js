import {
  authDb, clientIp, loginWithPin, rateLimitDistributed, readJsonBody, secureRequest, sendJson, sessionCookie,
} from '../_auth.js';

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Metode tidak didukung.' });
    const database = await authDb();
    if (!(await rateLimitDistributed(database, `login:${clientIp(req)}`, { limit: 20, windowMs: 60_000 }))) {
      return sendJson(res, 429, { error: 'Terlalu banyak percobaan login. Coba lagi sebentar.' });
    }
    const body = await readJsonBody(req, 4096);
    const { token, user } = await loginWithPin(req, database, { userId: body.userId, pin: body.pin });
    return sendJson(res, 200, { authenticated: true, mode: 'server', user }, {
      'set-cookie': sessionCookie(token, { secure: secureRequest(req) }),
    });
  } catch (err) {
    return sendJson(res, err.status ?? 500, {
      error: err.status ? err.message : 'Login gagal karena gangguan server.',
      code: err.code,
    });
  }
}
