import { randomBytes } from 'node:crypto';
import { Router } from 'express';

export function desktopGoogleAuth(key: string, origin: string) {
  const router = Router();
  const flows = new Map<string, {
    code: string;
    expires: number;
    credential?: { idToken: string | null; accessToken: string | null };
  }>();

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    for (const [id, flow] of flows) {
      if (flow.expires <= Date.now()) flows.delete(id);
    }
    next();
  });

  router.post('/begin', (req, res) => {
    if (req.headers.authorization !== `Bearer ${key}`) return res.sendStatus(403);
    if (flows.size >= 4) return res.sendStatus(429);
    const id = randomBytes(32).toString('hex');
    const code = randomBytes(32).toString('hex');
    flows.set(id, { code, expires: Date.now() + 180_000 });
    return res.json({ id, code });
  });

  router.post('/complete', (req, res) => {
    if (req.headers.origin !== origin || !req.is('application/json')) return res.sendStatus(403);
    const { id, code, idToken, accessToken } = req.body ?? {};
    const flow = flows.get(id);
    if (!flow || flow.credential || flow.code !== code) return res.sendStatus(404);
    const validToken = (token: unknown) => typeof token === 'string' && token.length > 0 && token.length <= 16_384;
    if (!validToken(idToken) && !validToken(accessToken)) return res.sendStatus(400);
    flow.credential = {
      idToken: validToken(idToken) ? idToken : null,
      accessToken: validToken(accessToken) ? accessToken : null,
    };
    return res.sendStatus(204);
  });

  router.post('/result', (req, res) => {
    if (req.headers.authorization !== `Bearer ${key}`) return res.sendStatus(403);
    const id = req.body?.id;
    const flow = flows.get(id);
    if (!flow) return res.sendStatus(404);
    if (!flow.credential) return res.sendStatus(202);
    flows.delete(id);
    return res.json(flow.credential);
  });

  return router;
}
